import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { test } from 'node:test';
import mongoose from 'mongoose';
import sharp from 'sharp';
import { configuredOrigins } from '../src/app-origin.js';
import { createApp } from '../src/app.js';
import { hashPassword } from '../src/auth/password.js';
import { createSessionConfig } from '../src/auth/session.js';
import { bookingDate } from '../src/bookings/availability.js';
import { confirmationEvent } from '../src/bookings/presentation.js';
import { sha256 } from '../src/documents/content.js';
import { Booking } from '../src/models/booking.js';
import { BookingDocument } from '../src/models/booking-document.js';
import { CenterIdentity } from '../src/models/center-identity.js';
import { DocumentAudit } from '../src/models/document-audit.js';
import { Notification } from '../src/models/notification.js';
import { ServiceCenter } from '../src/models/service-center.js';
import { User } from '../src/models/user.js';

const testOrigin = 'http://127.0.0.1:5173';
const strokes = [[[0.1, 0.5], [0.3, 0.2], [0.65, 0.7], [0.88, 0.45]]];
const objectId = () => new mongoose.Types.ObjectId();

function pdfText(buffer) {
  return [...buffer.toString('latin1').matchAll(/\[([^\]\r\n]*)\]\s*TJ/g)].map(([, row]) =>
    [...row.matchAll(/<([a-f0-9]+)>/gi)].map(([, hex]) => Buffer.from(hex, 'hex').toString('latin1')).join('')).join('\n');
}

async function testImage(color) {
  const png = await sharp({ create: { width: 16, height: 16, channels: 3, background: color } }).png().toBuffer();
  return `data:image/png;base64,${png.toString('base64')}`;
}

test('bons de prestation et restitution sur une base MongoDB isolée', async (t) => {
  const uri = process.env.TEST_MONGODB_URI || process.env.MONGODB_URI;
  assert.ok(uri, 'Configurez TEST_MONGODB_URI ou MONGODB_URI.');
  const dbName = `autocare_document_${randomUUID().replaceAll('-', '')}`;
  await mongoose.connect(uri, { dbName, serverSelectionTimeoutMS: 5000 });
  let server;
  t.after(async () => {
    try {
      if (server?.listening) await new Promise((resolve) => server.close(resolve));
      assert.equal(mongoose.connection.name, dbName);
      await mongoose.connection.dropDatabase();
    } finally {
      await mongoose.disconnect();
    }
  });
  await Promise.all([Booking, BookingDocument, CenterIdentity, DocumentAudit, Notification, ServiceCenter, User].map((model) => model.createIndexes()));
  const common = { city: 'Rabat', capacity: 2, categories: ['car-wash'] };
  const [center, otherCenter] = await ServiceCenter.create([
    { ...common, slug: 'centre-document', name: 'Centre Horizon', address: 'Avenue Horizon' },
    { ...common, slug: 'centre-exemple', name: 'Centre Démonstration', address: 'Avenue Exemple', demo: true },
  ]);
  const password = randomBytes(20).toString('hex');
  const passwordHash = await hashPassword(password);
  const records = await User.create([
    { role: 'client', fullName: 'Client Exemple', email: 'client@example.test' },
    { role: 'client', fullName: 'Autre Client', email: 'other@example.test' },
    { role: 'manager', fullName: 'Gestionnaire Horizon', email: 'manager@example.test', managedCenter: center._id },
    { role: 'manager', fullName: 'Gestionnaire Démo', email: 'demo@example.test', managedCenter: otherCenter._id },
    { role: 'admin', fullName: 'Admin Exemple', email: 'admin@example.test' },
  ].map((record) => ({ ...record, passwordHash })));
  const [owner, otherOwner, manager, otherManager, admin] = records;
  const sessions = await createSessionConfig({ connection: mongoose.connection, secret: randomBytes(32).toString('hex'), secure: false });
  server = createApp({ allowedOrigins: new Set([testOrigin]), sessions, secure: false }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  const base = `http://127.0.0.1:${server.address().port}/api`;

  function send(path, { cookie, body, method = body === undefined ? 'GET' : 'POST', origin = testOrigin } = {}) {
    const headers = { Origin: origin };
    if (cookie) headers.Cookie = cookie;
    if (body !== undefined) Object.assign(headers, { 'Content-Type': 'application/json', 'X-AutoCare-Request': '1' });
    return fetch(`${base}/${path}`, { method, headers, body: JSON.stringify(body) });
  }
  async function read(path, options, expected = 200) {
    const response = await send(path, options);
    assert.equal(response.status, expected, path);
    return response.json();
  }
  async function login(user) {
    const result = await send('auth/login', { body: { email: user.email, password } });
    assert.equal(result.status, 200);
    return result.headers.get('set-cookie').split(';')[0];
  }
  const [clientCookie, otherClientCookie, managerCookie, otherManagerCookie, adminCookie] = await Promise.all(records.map(login));
  async function reservation(site, at, staff) {
    const slot = new Date(at);
    const draft = await Booking.create({
      owner: owner._id, vehicle: objectId(), service: objectId(), packageId: objectId(), center: site._id, startsAt: slot,
      endsAt: new Date(at + 1800000), timeBlocks: [slot], lane: 1, priceMad: 120, durationMinutes: 30,
      vehicleName: 'volkswagen volkswagen golf 8 r-line', vehiclePlate: 'TEST-121', serviceName: 'Lavage automobile', packageName: 'Lavage complet',
      centerName: site.name, centerCity: site.city, centerAddress: site.address, demoCenter: site.demo, demoPricing: true,
      statusHistory: [confirmationEvent({ owner: owner._id, changedAt: new Date(at - 86400000), actorName: owner.fullName })],
    });
    return {
      id: draft.id,
      managerPath: `documents/manager/${draft.id}`,
      clientPath: `documents/client/${draft.id}`,
      advance: (status) => read(`manager/bookings/${draft.id}/status`, { cookie: staff, method: 'PATCH', body: { status } }),
    };
  }
  const first = await reservation(center, Date.now() - 3600000, managerCookie);
  const demo = await reservation(otherCenter, Date.now() - 7200000, otherManagerCookie);
  const centerPath = `admin/center-identities/${center.id}`;
  const logo = await testImage('#203070');
  const stamp = await testImage('#1B4B92');
  const identity = (body, cookie = adminCookie) => send(centerPath, { cookie, body, method: 'PATCH' });
  const signBody = (doc, extra = {}) => ({ version: doc.version, digest: doc.contentDigest, accepted: true, strokes, ...extra });
  const sign = (path, cookie, document, extra) => send(`${path}/signature`, { cookie, body: signBody(document, extra) });
  let document;
  let finalPdf;

  await t.test('préparation après restitution et périmètre par réservation et par rôle', async () => {
    assert.equal((await send(first.managerPath, { cookie: managerCookie, body: {} })).status, 409);
    assert.equal((await send(first.managerPath, { cookie: otherManagerCookie, body: {} })).status, 404);
    assert.equal((await send(first.managerPath, { cookie: adminCookie, body: {} })).status, 403);
    assert.equal((await send(first.clientPath, { cookie: otherClientCookie })).status, 404);
    assert.equal((await send(first.clientPath)).status, 401);
    assert.deepEqual(await read(first.clientPath, { cookie: clientCookie }), { document: null });
    for (const item of [first, demo]) {
      for (const status of ['vehicle_received', 'in_progress', 'quality_check', 'completed', 'ready_for_pickup', 'vehicle_returned']) {
        await item.advance(status);
      }
    }
    await ServiceCenter.updateOne({ _id: center._id }, { $set: { active: false } });
    assert.equal((await send(first.managerPath, { cookie: managerCookie, body: {} })).status, 403);
    await ServiceCenter.updateOne({ _id: center._id }, { $set: { active: true } });
  });

  await t.test('protection, validation et historique des images et renseignements du centre', async () => {
    assert.equal((await identity({ version: 0, logo }, managerCookie)).status, 403);
    assert.equal((await send(centerPath, { cookie: clientCookie })).status, 403);
    assert.equal((await send(centerPath, { cookie: adminCookie, body: { version: 0, logo }, method: 'PATCH', origin: 'https://evil.example.test' })).status, 403);
    assert.equal((await identity({ version: 0, logo: 'data:image/png;base64,PHN2Zz4=' })).status, 400);
    assert.equal((await identity({ version: 0, logo: `data:image/png;base64,${Buffer.alloc(256 * 1024 + 1).toString('base64')}` })).status, 400);
    assert.equal((await identity({ version: 0, logo, stamp })).status, 400);
    assert.equal((await identity({ version: 0, professional: { type: 'ICE', value: '123456789012345', verified: false } })).status, 400);
    assert.equal((await send(`admin/center-identities/${otherCenter.id}`, {
      cookie: adminCookie, method: 'PATCH', body: { version: 0, stamp, stampAuthorized: true },
    })).status, 400);
    const response = await identity({
      version: 0, logo, stamp, stampAuthorized: true, email: 'service@example.test', phone: '+212 555 010101',
      professional: { type: 'ICE', value: '123456789012345', verified: true },
    });
    assert.equal(response.status, 200);
    const identityData = (await response.json()).identity;
    assert.ok(identityData.logo && identityData.stamp);
    assert.equal(identityData.version, 1);
    const view = await read(centerPath, { cookie: adminCookie });
    assert.equal(view.history[0].authorName, admin.fullName);
    assert.ok(view.history[0].changes.includes('stamp'));
    assert.doesNotMatch(JSON.stringify(view), /base64|image\/png/);
    assert.equal((await send(`${centerPath}/stamp`)).status, 401);
    assert.equal((await identity({ version: 0, phone: '0000000' })).status, 409);
  });

  await t.test('émission unique, instantané complet et PDF de consultation sans signatures fictives', async () => {
    const requests = await Promise.all([send(first.managerPath, { cookie: managerCookie, body: {} }), send(first.managerPath, { cookie: managerCookie, body: {} })]);
    assert.deepEqual(requests.map(({ status }) => status).sort(), [200, 201]);
    const versions = await Promise.all(requests.map((result) => result.json()));
    document = versions[0].document;
    assert.deepEqual(versions[0], versions[1]);
    assert.equal(document.status, 'pending');
    assert.deepEqual(document.signatures, { manager: null, client: null });
    assert.match(document.reference, /^AC-[A-F0-9]{24}$/);
    assert.equal(document.snapshot.returnedBy, manager.fullName);
    assert.equal(document.snapshot.center.identityVersion, 1);
    assert.ok(document.snapshot.center.logoDigest && document.snapshot.center.stampDigest && document.snapshot.completedAt);
    assert.equal(document.snapshot.vehicleName, 'Volkswagen Golf 8 R-Line');
    assert.equal((await Booking.findById(first.id)).vehicleName, 'volkswagen volkswagen golf 8 r-line');
    assert.equal((await read(`bookings/${first.id}`, { cookie: clientCookie })).booking.vehicleName, 'Volkswagen Golf 8 R-Line');
    assert.equal(await BookingDocument.countDocuments({ booking: first.id }), 1);
    assert.equal((await send(`${first.managerPath}/pdf`, { cookie: otherManagerCookie })).status, 404);
    assert.equal((await send(`${first.clientPath}/pdf`, { cookie: otherClientCookie })).status, 404);
    const file = await send(`${first.clientPath}/pdf`, { cookie: clientCookie });
    assert.equal(file.status, 200);
    assert.equal(file.headers.get('content-type'), 'application/pdf');
    assert.equal(file.headers.get('cache-control'), 'no-store');
    const pdf = Buffer.from(await file.arrayBuffer());
    assert.equal(pdf.subarray(0, 4).toString(), '%PDF');
    const text = pdfText(pdf);
    assert.match(text, /Bon de prestation et de restitution/);
    assert.match(text, /Client Exemple/);
    assert.match(text, /Volkswagen Golf 8 R-Line/);
    assert.match(text, /Signature non recueillie/);
    assert.match(text, /prix de démonstration/);
    assert.match(text, /ni une facture fiscale ni une preuve\s+de paiement/);
    assert.doesNotMatch(text, /DOCUMENT DE DÉMONSTRATION/);
    assert.ok(pdf.includes(Buffer.from('/Subtype /Image')));
    assert.ok(pdf.includes(Buffer.from('/MediaBox [0 0 595.28 841.89]')));
    assert.ok(pdf.includes(Buffer.from(document.snapshot.verificationUrl)));
  });

  await t.test('signature volontaire et réservée à chaque partie, avec PDF final figé', async () => {
    assert.equal((await sign(first.clientPath, managerCookie, document)).status, 403);
    assert.equal((await sign(first.managerPath, clientCookie, document)).status, 403);
    assert.equal((await sign(first.managerPath, adminCookie, document)).status, 403);
    assert.equal((await sign(first.clientPath, otherClientCookie, document)).status, 404);
    assert.equal((await sign(first.managerPath, managerCookie, document, { role: 'client' })).status, 400);
    assert.equal((await sign(first.clientPath, clientCookie, document, { strokes: [[[0.1, 0.1]]] })).status, 400);
    assert.equal((await sign(first.clientPath, clientCookie, document, { accepted: false })).status, 400);
    assert.equal((await sign(first.clientPath, clientCookie, document, { digest: '0'.repeat(64) })).status, 409);
    await ServiceCenter.updateOne({ _id: center._id }, { $set: { active: false } });
    assert.equal((await sign(first.managerPath, managerCookie, document)).status, 403);
    assert.equal((await send(`${first.managerPath}/pdf`, { cookie: managerCookie })).status, 200);
    await ServiceCenter.updateOne({ _id: center._id }, { $set: { active: true } });
    const response = await sign(first.managerPath, managerCookie, document);
    assert.equal(response.status, 200);
    const partial = (await response.json()).document;
    assert.equal(partial.status, 'partial');
    assert.equal(partial.signatures.manager.user, manager.id);
    assert.equal(partial.signatures.manager.digest, document.contentDigest);
    assert.equal(partial.signatures.client, null);
    assert.doesNotMatch(JSON.stringify(partial), /strokes/);
    assert.equal((await identity({ version: 1, stamp: null, phone: '+212 555 010102' })).status, 200);
    const repeat = await Promise.all([sign(first.clientPath, clientCookie, document), sign(first.clientPath, clientCookie, document)]);
    for (const result of repeat) {
      assert.equal(result.status, 200);
      const signed = (await result.json()).document;
      assert.equal(signed.status, 'signed');
      assert.equal(signed.signatures.client.user, owner.id);
      assert.deepEqual(signed.signatures.manager, partial.signatures.manager);
      assert.equal(signed.signatures.client.version, 1);
      assert.equal(signed.signatures.client.at, signed.finalizedAt);
    }
    document = (await read(first.clientPath, { cookie: clientCookie })).document;
    const stored = await BookingDocument.findById(document.id).select('+finalPdf');
    assert.deepEqual(stored.signatures.client.strokes.toObject(), strokes);
    assert.equal(stored.snapshot.center.identityVersion, 1);
    assert.equal(await CenterIdentity.countDocuments({ center: center.id }), 2);
    finalPdf = Buffer.from(await (await send(`${first.managerPath}/pdf`, { cookie: managerCookie })).arrayBuffer());
    assert.equal(sha256(finalPdf), document.pdfDigest);
    assert.deepEqual(finalPdf, Buffer.from(stored.finalPdf));
    const text = pdfText(finalPdf);
    assert.match(text, /Signé par les deux parties/);
    assert.match(text, /Cachet du centre/);
    assert.doesNotMatch(text, /Signature non recueillie/);
    assert.ok(!text.includes('+212 555 010102'));
    assert.ok(finalPdf.includes(Buffer.from('/Subtype /Image')));
  });

  await t.test('démonstration et signatures simultanées des deux parties', async () => {
    const draft = (await read(demo.managerPath, { cookie: otherManagerCookie, body: {} }, 201)).document;
    const results = await Promise.all([sign(demo.managerPath, otherManagerCookie, draft), sign(demo.clientPath, clientCookie, draft)]);
    assert.deepEqual(results.map(({ status }) => status), [200, 200]);
    const { document: signed } = await read(demo.clientPath, { cookie: clientCookie });
    assert.equal(signed.status, 'signed');
    assert.equal(signed.signatures.manager.user, otherManager.id);
    assert.equal(signed.signatures.client.user, owner.id);
    assert.equal(signed.snapshot.center.stampDigest, null);
    const response = await send(`${demo.clientPath}/pdf`, { cookie: clientCookie });
    const text = pdfText(Buffer.from(await response.arrayBuffer()));
    assert.match(text, /DOCUMENT DE DÉMONSTRATION/);
    assert.match(text, /prix de démonstration/);
    assert.doesNotMatch(text, /Cachet du centre/);
  });

  await t.test('consultations administratives et téléchargements journalisés, avec filtres', async () => {
    const list = 'admin/documents';
    const detail = `${list}/${document.id}`;
    assert.equal((await send(list)).status, 401);
    for (const cookie of [clientCookie, managerCookie, otherManagerCookie]) {
      assert.equal((await send(list, { cookie })).status, 403);
      assert.equal((await send(`${detail}/pdf`, { cookie })).status, 403);
    }
    const day = bookingDate(Date.parse(document.issuedAt));
    const filtered = new URLSearchParams({ center: center.id, reference: document.reference.slice(0, 10), status: 'signed', from: day, to: day });
    const all = await read(list, { cookie: adminCookie });
    assert.equal(all.total, 2);
    const selection = await read(`${list}?${filtered}`, { cookie: adminCookie });
    assert.deepEqual(selection.documents.map(({ reference }) => reference), [document.reference]);
    assert.doesNotMatch(JSON.stringify(selection), /TEST-121|Client Exemple|strokes/);
    assert.equal((await send(`${list}?from=2026-02-30`, { cookie: adminCookie })).status, 400);
    assert.equal((await send(`${detail}/signature`, { cookie: adminCookie, body: signBody(document) })).status, 404);
    const downloaded = await send(`${detail}/pdf`, { cookie: adminCookie });
    assert.equal(downloaded.status, 200);
    assert.deepEqual(Buffer.from(await downloaded.arrayBuffer()), finalPdf);
    const adminDetail = await read(detail, { cookie: adminCookie });
    assert.equal(adminDetail.integrity, 'verified');
    assert.equal(adminDetail.preparedBy.id, manager.id);
    assert.deepEqual(adminDetail.events.map(({ action }) => action), ['view', 'download']);
    assert.ok(adminDetail.events.every(({ actor }) => actor === admin.id));
    assert.equal(await DocumentAudit.countDocuments({ action: 'list', actor: admin._id }), 2);
  });

  await t.test('vérification QR minimale, contrôle du PDF et accès stable après réaffectation', async () => {
    const url = new URL(document.snapshot.verificationUrl);
    assert.equal(url.origin, testOrigin);
    const token = url.pathname.split('/').at(-1);
    const route = `documents/verify/${token}`;
    const verified = await read(route);
    assert.deepEqual(Object.keys(verified).sort(), ['reference', 'center', 'issuedAt', 'status', 'version', 'integrity', 'pdfDigest'].sort());
    assert.equal(verified.pdfDigest, sha256(finalPdf));
    assert.equal(verified.integrity, 'verified');
    assert.equal((await send(`${route}/pdf`)).status, 404);
    assert.equal((await send('documents/verify/' + 'a'.repeat(32))).status, 404);
    const transfer = await send(`admin/managers/${manager.id}`, { cookie: adminCookie, method: 'PATCH', body: { centerId: otherCenter.id } });
    assert.equal(transfer.status, 200);
    assert.equal((await send(first.managerPath, { cookie: managerCookie })).status, 401);
    const newManagerCookie = await login(manager);
    assert.equal((await send(first.managerPath, { cookie: newManagerCookie })).status, 404);
    assert.equal((await read(route)).center, center.name);

    await BookingDocument.updateOne({ _id: document.id }, { $set: { finalPdf: Buffer.from('altération simulée') } });
    assert.equal((await read(route)).integrity, 'mismatch');
    assert.equal((await send(`admin/documents/${document.id}/pdf`, { cookie: adminCookie })).status, 409);
    assert.equal((await send(`${first.clientPath}/pdf`, { cookie: clientCookie })).status, 409);
    assert.equal((await sign(first.clientPath, clientCookie, document)).status, 409);
  });

  await t.test('un nouveau QR HTTPS suit APP_ORIGIN et ignore les noms transmis par la requête', async () => {
    const formerPdf = await send(`${demo.clientPath}/pdf`, { cookie: clientCookie });
    assert.equal(formerPdf.status, 200);
    const formerBytes = Buffer.from(await formerPdf.arrayBuffer());
    const reservationForQr = await reservation(otherCenter, Date.now() - 4 * 3600000, otherManagerCookie);
    for (const status of ['vehicle_received', 'in_progress', 'quality_check', 'completed', 'ready_for_pickup', 'vehicle_returned']) {
      await reservationForQr.advance(status);
    }
    const origin = 'https://autocare.example.org';
    const secureSessions = await createSessionConfig({
      connection: mongoose.connection, secret: randomBytes(32).toString('hex'), secure: true,
    });
    const listener = createApp({ allowedOrigins: configuredOrigins(origin, true), sessions: secureSessions, secure: true })
      .listen(0, '127.0.0.1');
    try {
      await once(listener, 'listening');
      const testServer = `http://127.0.0.1:${listener.address().port}`;
      const headers = {
        Origin: origin, 'X-Forwarded-Proto': 'https', 'X-Forwarded-Host': 'untrusted.example.org',
        'Content-Type': 'application/json', 'X-AutoCare-Request': '1',
      };
      const auth = await fetch(`${testServer}/api/auth/login`, {
        method: 'POST', headers, body: JSON.stringify({ email: otherManager.email, password }),
      });
      assert.equal(auth.status, 200);
      const response = await fetch(`${testServer}/api/${reservationForQr.managerPath}`, {
        method: 'POST', headers: { ...headers, Cookie: auth.headers.get('set-cookie').split(';')[0] }, body: '{}',
      });
      assert.equal(response.status, 201);
      const qr = new URL((await response.json()).document.snapshot.verificationUrl);
      assert.equal(qr.origin, origin);
      assert.match(qr.pathname, /^\/verification\/[A-Za-z0-9_-]{32}$/);
      assert.equal(new URL((await read(demo.clientPath, { cookie: clientCookie })).document.snapshot.verificationUrl).origin, testOrigin);
      const after = await send(`${demo.clientPath}/pdf`, { cookie: clientCookie });
      assert.equal(after.status, 200);
      assert.deepEqual(Buffer.from(await after.arrayBuffer()), formerBytes);
    } finally {
      await new Promise((resolve) => listener.close(resolve));
    }
  });
});
