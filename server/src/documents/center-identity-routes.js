import express, { Router } from 'express';
import sharp from 'sharp';
import { isEmail, normalizeEmail } from '../auth/identity.js';
import { requireRole, requireUser, sessionRequestPolicy } from '../auth/request-policy.js';
import { isId, validFields } from '../admin/validation.js';
import { CenterIdentity } from '../models/center-identity.js';
import { ServiceCenter } from '../models/service-center.js';
import { sha256 } from './content.js';

const maxImageBytes = 256 * 1024;
const maxEncoded = Math.ceil(maxImageBytes / 3) * 4;
const png = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const jpeg = Buffer.from([255, 216, 255]);
const invalid = { message: 'Les informations de l’identité du centre sont invalides.' };
const conflict = { message: 'L’identité du centre a changé. Actualisez-la avant de réessayer.' };

async function normalizeImage(value) {
  if (typeof value !== 'string' || value.length > maxEncoded + 30) return null;
  const parts = /^data:image\/(png|jpeg);base64,([A-Za-z0-9+/]+={0,2})$/.exec(value);
  if (!parts) return null;
  const [, type, encoded] = parts;
  const bytes = Buffer.from(encoded, 'base64');
  const signature = type === 'png' ? png : jpeg;
  if (bytes.length > maxImageBytes || bytes.toString('base64') !== encoded
    || !bytes.subarray(0, signature.length).equals(signature)) return null;
  try {
    const image = sharp(bytes, { limitInputPixels: 1000000, failOn: 'warning' });
    const metadata = await image.metadata();
    if (metadata.format !== type || (metadata.pages ?? 1) !== 1) return null;
    const data = await image.autoOrient().resize(500, 500, { fit: 'inside', withoutEnlargement: true }).png().toBuffer();
    return { data, digest: sha256(data) };
  } catch {
    return null;
  }
}

function presentIdentity(identity) {
  return {
    version: identity?.version ?? 0, email: identity?.email ?? '', phone: identity?.phone ?? '',
    professional: identity?.professional ?? null, logo: Boolean(identity?.logo), stamp: Boolean(identity?.stamp),
  };
}

function readProfessional(value, current, author) {
  if (value === null) return null;
  if (!validFields(value, ['type', 'value', 'verified'], ['type', 'value', 'verified'])) return undefined;
  if (!['ICE', 'RC', 'IF'].includes(value.type) || typeof value.value !== 'string' || value.verified !== true) return undefined;
  const number = value.value.trim().toUpperCase();
  const pattern = value.type === 'ICE' ? /^\d{15}$/ : /^[A-Z0-9][A-Z0-9 ./-]{0,39}$/;
  if (!pattern.test(number)) return undefined;
  if (current?.type === value.type && current.value === number) return current;
  return { type: value.type, value: number, verifiedAt: new Date(), verifiedBy: author };
}

export function createCenterIdentityRouter(config) {
  const router = Router();
  router.use(sessionRequestPolicy(config), config.sessions.middleware, requireUser, requireRole('admin'));
  router.param('id', async (request, response, next, id) => {
    if (!isId(id)) return response.status(400).json({ message: 'Identifiant de centre invalide.' });
    request.center = await ServiceCenter.findById(id).select('name demo');
    if (!request.center) return response.status(404).json({ message: 'Centre introuvable.' });
    next();
  });

  router.get('/:id', async (request, response) => {
    const latest = await CenterIdentity.find({ center: request.center._id })
      .sort({ version: -1 }).limit(20);
    response.json({
      center: { name: request.center.name, demo: request.center.demo },
      identity: presentIdentity(latest[0]),
      history: latest.map(({ version, authorName, at, changes }) => ({ version, authorName, at, changes })),
    });
  });

  router.patch('/:id', express.json({ limit: '720kb' }), async (request, response) => {
    const { body, center, user } = request;
    if (!validFields(body, ['version', 'email', 'phone', 'professional', 'logo', 'stamp', 'stampAuthorized'], ['version'])
      || !Number.isSafeInteger(body.version) || body.version < 0 || Object.keys(body).length < 2) {
      return response.status(400).json(invalid);
    }
    if (center.demo && body.stamp != null) {
      return response.status(400).json({ message: 'Le cachet est indisponible pour les centres de démonstration.' });
    }
    if (body.stamp != null && body.stampAuthorized !== true) {
      return response.status(400).json({ message: 'Confirmez l’autorisation d’utiliser le cachet fourni.' });
    }

    const current = await CenterIdentity.findOne({ center: center._id }).sort({ version: -1 }).select('+logo.data +stamp.data');
    if ((current?.version ?? 0) !== body.version) return response.status(409).json(conflict);
    const { email, phone, professional, logo, stamp } = current?.toObject() ?? {};
    const next = { email, phone, professional, logo, stamp };
    const changes = [];

    if (Object.hasOwn(body, 'email')) {
      const address = normalizeEmail(body.email);
      if (typeof body.email !== 'string' || (body.email.trim() && !isEmail(address))) return response.status(400).json(invalid);
      if (address !== (email ?? '')) { next.email = address; changes.push('email'); }
    }
    if (Object.hasOwn(body, 'phone')) {
      const number = typeof body.phone === 'string' ? body.phone.trim() : null;
      if (number === null || (number && (!/^\+?[0-9 ()-]{7,28}$/.test(number) || number.replace(/\D/g, '').length < 7))) {
        return response.status(400).json(invalid);
      }
      if (number !== (phone ?? '')) { next.phone = number; changes.push('phone'); }
    }
    if (Object.hasOwn(body, 'professional')) {
      const verified = readProfessional(body.professional, professional, user._id);
      if (verified === undefined) return response.status(400).json({ message: 'Renseignez un identifiant professionnel valide et confirmez sa vérification.' });
      if (verified !== (professional ?? null)) { next.professional = verified; changes.push('professional'); }
    }
    for (const kind of ['logo', 'stamp']) {
      if (!Object.hasOwn(body, kind)) continue;
      const image = body[kind] === null ? null : await normalizeImage(body[kind]);
      if (image === null && body[kind] !== null) {
        return response.status(400).json({ message: 'Choisissez une image PNG ou JPEG valide de 256 Ko maximum et d’au plus un million de pixels.' });
      }
      if (image?.digest !== next[kind]?.digest) { next[kind] = image; changes.push(kind); }
    }
    if (!changes.length) return response.json({ identity: presentIdentity(current) });
    try {
      const updated = await CenterIdentity.create({
        ...next, center: center._id, version: body.version + 1, author: user._id, authorName: user.fullName,
        at: new Date(), changes,
      });
      response.json({ identity: presentIdentity(updated) });
    } catch (error) {
      if (error.code !== 11000) throw error;
      response.status(409).json(conflict);
    }
  });

  return router;
}
