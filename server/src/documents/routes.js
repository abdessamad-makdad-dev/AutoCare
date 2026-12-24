import express, { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { isId, validFields } from '../admin/validation.js';
import { canSignIn, credentialsScope, managerAccounts, roleOf } from '../auth/identity.js';
import { requireRole, requireUser, sessionRequestPolicy } from '../auth/request-policy.js';
import { Booking } from '../models/booking.js';
import { BookingDocument } from '../models/booking-document.js';
import { DocumentAudit } from '../models/document-audit.js';
import { ServiceCenter } from '../models/service-center.js';
import { User } from '../models/user.js';
import { contentDigest, documentContent, documentIntegrity, presentDocument, sha256 } from './content.js';
import { documentAssets, renderDocumentPdf } from './pdf.js';

const missing = { message: 'Bon introuvable.' };
const unavailable = { message: 'Le bon est disponible après la restitution du véhicule.' };
const damaged = { message: 'L’intégrité du bon ne peut pas être confirmée.' };
const statuses = ['pending', 'partial', 'signed'];
const datePattern = /^\d{4}-\d{2}-\d{2}$/;

function validStrokes(strokes) {
  if (!Array.isArray(strokes) || strokes.length < 1 || strokes.length > 40) return false;
  let points = 0;
  let length = 0;
  for (const stroke of strokes) {
    if (!Array.isArray(stroke) || !stroke.length) return false;
    points += stroke.length;
    if (points > 1500) return false;
    let previous;
    for (const point of stroke) {
      if (!Array.isArray(point) || point.length !== 2 || !point.every((value) => Number.isFinite(value) && value >= 0 && value <= 1)) return false;
      if (previous) length += Math.hypot(point[0] - previous[0], point[1] - previous[1]);
      previous = point;
    }
  }
  return length >= 0.07;
}

async function managerCanWrite(request, response) {
  const [authorized, active] = await Promise.all([
    User.exists({ ...credentialsScope(request.user), ...managerAccounts, managedCenter: request.booking.center,
      active: { $ne: false }, activationRequired: { $ne: true } }),
    ServiceCenter.exists({ _id: request.booking.center, active: true }),
  ]);
  if (!authorized) response.status(401).json({ message: 'Votre session a changé. Reconnectez-vous.' });
  else if (!active) response.status(403).json({ message: 'Ce centre est désactivé. Le bon est en lecture seule.' });
  return Boolean(authorized && active);
}

async function managerWrite(request, response, next) {
  if (await managerCanWrite(request, response)) next();
}

async function prepare(request, response, origin) {
  const { booking, user } = request;
  if (booking.status !== 'vehicle_returned') return response.status(409).json(unavailable);
  if (request.body && Object.keys(request.body).length) return response.status(400).json({ message: 'Le bon est établi à partir de la réservation.' });
  let document = await BookingDocument.findOne({ booking: booking._id, center: booking.center });
  if (document) return response.json({ document: presentDocument(document) });
  const center = await ServiceCenter.findById(booking.center);
  if (!center?.active) return response.status(403).json({ message: 'Ce centre est désactivé.' });
  const content = await documentContent(booking, center, user, origin);
  if (!content) return response.status(409).json({ message: 'Les informations de restitution ou du client sont incomplètes.' });
  if (!await managerCanWrite(request, response)) return;
  try {
    document = await BookingDocument.create(content);
    response.status(201).json({ document: presentDocument(document) });
  } catch (error) {
    if (error.code !== 11000 || !error.keyPattern?.booking) throw error;
    document = await BookingDocument.findOne({ booking: booking._id, center: booking.center });
    response.json({ document: presentDocument(document) });
  }
}

async function signDocument(request, response, role) {
  const body = request.body;
  if (!validFields(body, ['version', 'digest', 'accepted', 'strokes'], ['version', 'digest', 'accepted', 'strokes'])
    || !Number.isSafeInteger(body.version) || typeof body.digest !== 'string' || !/^[a-f0-9]{64}$/.test(body.digest)
    || body.accepted !== true || !validStrokes(body.strokes)) {
    return response.status(400).json({ message: 'Tracez votre signature et confirmez votre accord avec cette version du bon.' });
  }
  const { booking, user } = request;
  if (booking.status !== 'vehicle_returned') return response.status(409).json(unavailable);
  const scope = { booking: booking._id, owner: booking.owner, center: booking.center };
  const other = role === 'client' ? 'manager' : 'client';
  const signatureKey = `signatures.${role}`;
  // A first-signature race can require one retry against the partial document.
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const document = await BookingDocument.findOne(scope);
    if (!document) return response.status(404).json(missing);
    if (body.version !== document.version || body.digest !== document.contentDigest) {
      return response.status(409).json({ message: 'Consultez la version actuelle avant de signer.' });
    }
    if (contentDigest(document.version, document.snapshot) !== document.contentDigest) return response.status(409).json(damaged);
    if (document.signatures[role]) {
      if (!document.signatures[role].user.equals(user._id)) {
        return response.status(409).json({ message: 'Cette partie a déjà validé le bon.' });
      }
      if (document.status === 'signed') {
        const sealed = await BookingDocument.findOne({ _id: document._id, status: 'signed' }).select('+finalPdf');
        if (!sealed || documentIntegrity(sealed) !== 'verified') return response.status(409).json(damaged);
      }
      return response.json({ document: presentDocument(document) });
    }
    if (document.status === 'signed') return response.status(409).json(damaged);

    const at = new Date();
    const signature = { user: user._id, name: user.fullName, at, version: document.version, digest: document.contentDigest, strokes: body.strokes };
    const changes = { [signatureKey]: signature, status: 'partial' };
    if (document.signatures[other]) {
      const images = await documentAssets(document.snapshot);
      if (!images) return response.status(409).json(damaged);
      const candidate = document.toObject();
      candidate.signatures[role] = signature;
      candidate.status = 'signed';
      candidate.finalizedAt = at;
      const pdf = await renderDocumentPdf(candidate, images);
      Object.assign(changes, { status: 'signed', finalizedAt: at, finalPdf: pdf, pdfDigest: sha256(pdf) });
    }
    if (role === 'manager') {
      if (!await managerCanWrite(request, response)) return;
    } else {
      const current = await User.findOne(credentialsScope(user));
      if (!canSignIn(current) || roleOf(current) !== 'client') {
        return response.status(401).json({ message: 'Votre session a changé. Reconnectez-vous.' });
      }
    }
    const updated = await BookingDocument.findOneAndUpdate(
      { _id: document._id, status: document.status, [signatureKey]: { $exists: false }, contentDigest: body.digest },
      { $set: changes },
      { returnDocument: 'after', runValidators: true },
    );
    if (updated) return response.json({ document: presentDocument(updated) });
  }
  response.status(409).json({ message: 'Le bon a changé. Actualisez-le avant de réessayer.' });
}

async function download(document, response, beforeSend) {
  if (!document) return response.status(404).json(missing);
  if (documentIntegrity(document) === 'mismatch') return response.status(409).json(damaged);
  let pdf = document.finalPdf;
  if (document.status !== 'signed') {
    const images = await documentAssets(document.snapshot);
    if (!images) return response.status(409).json(damaged);
    pdf = await renderDocumentPdf(document, images);
  }
  if (beforeSend) await beforeSend();
  response.set('X-Content-Type-Options', 'nosniff').attachment(`${document.reference}.pdf`).type('application/pdf').send(pdf);
}

export function createPartyDocumentsRouter(config, role) {
  const router = Router();
  router.use(sessionRequestPolicy(config), config.sessions.middleware, requireUser, requireRole(role));
  router.param('id', async (request, response, next, id) => {
    if (!isId(id)) return response.status(400).json({ message: 'Identifiant de réservation invalide.' });
    const scope = role === 'client' ? { owner: request.user._id } : { center: request.user.managedCenter };
    request.booking = await Booking.findOne({ _id: id, ...scope });
    if (!request.booking) return response.status(404).json(missing);
    next();
  });
  const scope = ({ booking }) => ({ booking: booking._id, owner: booking.owner, center: booking.center });

  router.get('/:id', async (request, response) => {
    const document = await BookingDocument.findOne(scope(request));
    response.json({ document: document ? presentDocument(document) : null });
  });
  router.get('/:id/pdf', async (request, response) => {
    const document = await BookingDocument.findOne(scope(request)).select('+finalPdf');
    await download(document, response);
  });
  if (role === 'manager') {
    router.post('/:id', express.json({ limit: '2kb' }), managerWrite, (request, response) => prepare(request, response, config.origin));
  }
  router.post('/:id/signature', express.json({ limit: '48kb' }), ...(role === 'manager' ? [managerWrite] : []),
    (request, response) => signDocument(request, response, role));
  return router;
}

function dateValue(value) {
  return datePattern.test(value) && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;
}

function readFilters(query) {
  const { center, reference, status, from, to, page = '1' } = query;
  if (!Object.entries(query).every(([key, value]) => ['center', 'reference', 'status', 'from', 'to', 'page'].includes(key) && typeof value === 'string')
    || (center && !isId(center)) || (reference && !/^(?:A|AC|AC-[a-f0-9]{0,24})$/i.test(reference))
    || (status && !statuses.includes(status)) || (from && !dateValue(from)) || (to && !dateValue(to))
    || (from && to && from > to) || !/^[1-9]\d{0,3}$/.test(page)) return null;
  return {
    ...(center && { center }),
    ...(reference && { reference: reference.toUpperCase() }),
    ...(status && { status }), ...(from && { from }), ...(to && { to }),
    page: Number(page),
  };
}

function audit(request, action, details) {
  return DocumentAudit.create({
    action, actor: request.user._id, actorName: request.user.fullName, at: new Date(), ...details,
  });
}

export function createAdminDocumentsRouter(config) {
  const router = Router();
  router.use(sessionRequestPolicy(config), config.sessions.middleware, requireUser, requireRole('admin'));
  router.param('id', async (request, response, next, id) => {
    if (!isId(id)) return response.status(400).json({ message: 'Identifiant de bon invalide.' });
    request.document = await BookingDocument.findById(id).select('+finalPdf');
    if (!request.document) return response.status(404).json(missing);
    next();
  });
  router.get('/', async (request, response) => {
    const filters = readFilters(request.query);
    if (!filters) return response.status(400).json({ message: 'Filtres documentaires invalides.' });
    const { center, reference, status, from, to, page } = filters;
    const scope = {
      ...(center && { center }), ...(reference && { reference: { $regex: `^${reference}` } }), ...(status && { status }),
      ...((from || to) && { issuedDay: { ...(from && { $gte: from }), ...(to && { $lte: to }) } }),
    };
    const limit = 25;
    const [documents, total, centers] = await Promise.all([
      BookingDocument.find(scope).select('reference issuedAt status snapshot.center.name').sort({ issuedAt: -1, _id: -1 })
        .skip((page - 1) * limit).limit(limit),
      BookingDocument.countDocuments(scope),
      ServiceCenter.find().select('name city').sort({ name: 1 }),
    ]);
    await audit(request, 'list', { filters });
    response.json({
      documents: documents.map(({ id, reference: number, issuedAt, status: state, snapshot }) =>
        ({ id, reference: number, issuedAt, status: state, center: snapshot.center.name })),
      page, total, limit, centers: centers.map(({ id, name, city }) => ({ id, name, city })),
    });
  });
  router.get('/:id', async (request, response) => {
    const document = request.document;
    await audit(request, 'view', { document: document._id });
    const events = await DocumentAudit.find({ document: document._id }).sort({ at: -1, _id: -1 }).limit(25).select('action actor actorName at');
    response.json({
      document: presentDocument(document), integrity: documentIntegrity(document),
      preparedBy: { id: document.preparedBy, name: document.preparedByName }, events,
    });
  });
  router.get('/:id/pdf', (request, response) => download(request.document, response,
    () => audit(request, 'download', { document: request.document._id })));
  return router;
}

export function createDocumentVerificationRouter() {
  const router = Router();
  router.use((_request, response, next) => {
    response.set({ 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow', 'Referrer-Policy': 'no-referrer' });
    next();
  });
  router.get('/:token', rateLimit({ windowMs: 60_000, limit: 60, standardHeaders: 'draft-8', legacyHeaders: false,
    message: { message: 'Trop de demandes de vérification.' } }), async (request, response) => {
    if (!/^[A-Za-z0-9_-]{32}$/.test(request.params.token)) return response.status(404).json(missing);
    const document = await BookingDocument.findOne({ verificationId: request.params.token })
      .select('reference version snapshot issuedAt status contentDigest pdfDigest +finalPdf');
    if (!document) return response.status(404).json(missing);
    const integrity = documentIntegrity(document);
    response.json({
      reference: document.reference, center: document.snapshot.center.name, issuedAt: document.issuedAt, status: document.status,
      version: document.version, integrity, ...(integrity === 'verified' && { pdfDigest: document.pdfDigest }),
    });
  });
  return router;
}
