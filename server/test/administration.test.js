import assert from 'node:assert/strict';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { test } from 'node:test';
import mongoose from 'mongoose';
import { bootstrapAdmin } from '../src/admin/bootstrap.js';
import { createApp } from '../src/app.js';
import { hashPassword, verifyPassword } from '../src/auth/password.js';
import { createSessionConfig } from '../src/auth/session.js';
import { bookingDateRange } from '../src/bookings/availability.js';
import { Booking } from '../src/models/booking.js';
import { Service } from '../src/models/service.js';
import { ServiceCenter } from '../src/models/service-center.js';
import { User } from '../src/models/user.js';
import { seedServices } from '../src/services/seed.js';

const origin = 'http://127.0.0.1:5173';
const randomSecret = () => randomBytes(32).toString('hex');
const invitation = () => {
  const token = randomSecret();
  return { token, digest: createHash('sha256').update(token, 'ascii').digest('hex') };
};
const cookieFrom = (response) => response.headers.get('set-cookie')?.split(';')[0];
const centerInput = {
  slug: 'casablanca-sud', name: 'AutoCare Casablanca Sud', city: 'Casablanca', address: 'Quartier Sud',
  categories: ['car-wash'], capacity: 2, availability: Array.from({ length: 7 }, (_, day) => ({ day, opensAt: 540, closesAt: 1080 })),
};

test('administration AutoCare sur une base MongoDB isolée', async (t) => {
  const uri = process.env.TEST_MONGODB_URI || process.env.MONGODB_URI;
  assert.ok(uri, 'Configurez TEST_MONGODB_URI ou MONGODB_URI.');
  const dbName = `autocare_admin_${randomUUID().replaceAll('-', '')}`;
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
  await Promise.all([Booking, ServiceCenter, User].map((model) => model.createIndexes()));
  const sessions = await createSessionConfig({ connection: mongoose.connection, secret: randomSecret(), secure: false });
  let trackingTime;
  server = createApp({ allowedOrigins: new Set([origin]), sessions, secure: false, bookingNow: () => trackingTime ?? Date.now() })
    .listen(0, '127.0.0.1');
  await once(server, 'listening');
  const base = `http://127.0.0.1:${server.address().port}/api`;

  function send(path, { cookie, body, method = body === undefined ? 'GET' : 'POST', from = origin, marker = true } = {}) {
    const headers = { Origin: from };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (marker && method !== 'GET') headers['X-AutoCare-Request'] = '1';
    if (cookie) headers.Cookie = cookie;
    return fetch(`${base}/${path}`, { method, headers, body: JSON.stringify(body) });
  }
  async function json(path, options, status = 200) {
    const response = await send(path, options);
    assert.equal(response.status, status, path);
    return response.json();
  }
  const adminPassword = randomSecret();
  const managerPassword = randomSecret();
  const adminEmail = 'administration@example.test';
  const clientEmail = 'conducteur@example.test';
  const managerEmail = 'responsable@example.test';
  const legacyEmail = 'gestionnaire-sprint1@example.test';
  const login = (email, password) => send('auth/login', { body: { email, password } });
  let admin;
  let adminId;
  let client;
  let clientId;
  let legacy;
  let centerA;
  let centerB;
  let manager;
  let managerCookie;
  let firstBooking;
  let secondBooking;
  let firstInvitation;

  const adminPatch = (path, body) => send(`admin/${path}`, { cookie: admin, method: 'PATCH', body });
  const activate = (token, password = managerPassword) => send('auth/activate-manager', { body: { token, password } });

  await t.test('amorçage manuel, compte distinct et initialisation unique même en parallèle', async () => {
    const register = await send('auth/register', { body: { fullName: 'Client AutoCare', email: clientEmail, password: randomSecret() } });
    assert.equal(register.status, 201);
    clientId = (await register.json()).user.id;
    client = cookieFrom(register);
    await assert.rejects(bootstrapAdmin({ fullName: 'Compte existant', email: clientEmail, password: adminPassword }), /adresse est déjà utilisée/);
    const result = await Promise.allSettled([
      bootstrapAdmin({ fullName: 'Admin AutoCare', email: adminEmail, password: adminPassword }),
      bootstrapAdmin({ fullName: 'Admin AutoCare', email: 'autre-admin@example.test', password: adminPassword }),
    ]);
    assert.equal(result.filter((item) => item.status === 'fulfilled').length, 1);
    await assert.rejects(bootstrapAdmin({ fullName: 'Admin AutoCare', email: adminEmail, password: adminPassword }), /existe déjà/);
    const storedAdmin = await User.findOne({ role: 'admin' }).select('+passwordHash');
    assert.ok(await verifyPassword(adminPassword, storedAdmin.passwordHash));
    assert.equal((await User.findById(clientId)).role, 'client');
    const response = await login(storedAdmin.email, adminPassword);
    assert.equal(response.status, 200);
    assert.equal((await response.json()).user.role, 'admin');
    adminId = storedAdmin.id;
    admin = cookieFrom(response);
    const indexList = await User.listIndexes();
    assert.ok(indexList.some((index) => index.key.initialAdmin && index.unique && index.partialFilterExpression.initialAdmin));
    assert.ok(indexList.some((index) => index.key.activationDigest && index.unique && index.partialFilterExpression.activationDigest));
  });

  await t.test('routes réservées à l’administrateur et politique inter-origines', async () => {
    assert.equal((await send('admin/dashboard')).status, 401);
    assert.equal((await send('admin/dashboard', { cookie: client })).status, 403);
    assert.deepEqual(await json('admin/dashboard', { cookie: admin }), { centers: 0, activeCenters: 0, managers: 0, pendingManagers: 0 });
    for (const settings of [{ from: 'https://autre.example.test' }, { marker: false }]) {
      const denied = await send('admin/centers', { cookie: admin, body: centerInput, ...settings });
      assert.equal(denied.status, 403);
      assert.equal(denied.headers.get('access-control-allow-origin'), null);
    }
    assert.equal((await send('manager/bookings', { cookie: admin })).status, 403);
    assert.equal((await send('bookings', { cookie: admin })).status, 403);
  });

  await t.test('création, modification et validations des centres', async () => {
    assert.equal((await send('admin/centers', { cookie: admin, body: { ...centerInput, demo: true } })).status, 400);
    ({ center: centerA } = await json('admin/centers', { cookie: admin, body: centerInput }, 201));
    ({ center: centerB } = await json('admin/centers', { cookie: admin, body: { ...centerInput, slug: 'casablanca-nord', name: 'AutoCare Casablanca Nord' } }, 201));
    assert.equal((await send('admin/centers', { cookie: admin, body: centerInput })).status, 409);
    assert.equal((await adminPatch('centers/xyz', { active: false })).status, 400);
    for (const body of [
      { slug: 'modification' }, { capacity: '2' }, { capacity: 21 }, { active: 'false' },
      { categories: ['car-wash', 'car-wash'] }, { categories: ['inconnue'] }, { availability: [null] },
      { availability: [{ day: 2, opensAt: 545, closesAt: 1080 }] }, { availability: [{ day: 2, opensAt: 550, closesAt: 540 }] },
      { availability: [centerInput.availability[0], centerInput.availability[0]] },
    ]) assert.equal((await adminPatch(`centers/${centerA.id}`, body)).status, 400);
    const changes = { name: 'AutoCare Sud', address: 'Avenue Sud', capacity: 3 };
    const updated = await adminPatch(`centers/${centerA.id}`, changes);
    assert.equal(updated.status, 200);
    ({ center: centerA } = await updated.json());
    assert.equal(centerA.name, changes.name);
    assert.equal(centerA.address, changes.address);
    assert.equal(centerA.capacity, 3);
    assert.equal(centerA.slug, centerInput.slug);

    await User.create({ fullName: 'Gestionnaire Sprint 1', email: legacyEmail, managedCenter: centerA.id, passwordHash: await hashPassword(managerPassword) });
    const response = await login(legacyEmail, managerPassword);
    assert.equal(response.status, 200);
    assert.equal((await response.json()).user.role, 'manager');
    legacy = cookieFrom(response);
    assert.equal((await send('admin/dashboard', { cookie: legacy })).status, 403);
  });

  await t.test('création des gestionnaires et refus des élévations de privilèges', async () => {
    firstInvitation = invitation();
    const payload = { fullName: 'Gestionnaire AutoCare', email: managerEmail, centerId: centerA.id, activationDigest: firstInvitation.digest };
    for (const cookie of [client, legacy]) {
      for (const route of ['centers', 'managers']) assert.equal((await send(`admin/${route}`, { cookie })).status, 403);
      assert.equal((await send('admin/managers', { cookie, body: payload })).status, 403);
      assert.equal((await send(`admin/centers/${centerA.id}`, { cookie, method: 'PATCH', body: { active: false } })).status, 403);
    }
    const registration = await json('auth/register', { body: {
      fullName: 'Autre client', email: 'autre-client@example.test', password: randomSecret(),
      role: 'admin', managedCenter: centerA.id, active: false, activationRequired: true, credentialVersion: 15,
    } }, 201);
    assert.equal(registration.user.role, undefined);
    const persisted = await User.findById(registration.user.id);
    assert.equal(persisted.role, 'client');
    assert.equal(persisted.managedCenter, undefined);
    assert.equal(persisted.active, true);
    assert.equal(persisted.credentialVersion, 0);
    assert.equal((await send('account/profile', { cookie: client, method: 'PATCH', body: { fullName: 'Client', role: 'admin' } })).status, 400);
    assert.equal((await send('admin/managers', { cookie: admin, body: { ...payload, role: 'admin' } })).status, 400);
    assert.equal((await send('admin/managers', { cookie: admin, body: { ...payload, centerId: new mongoose.Types.ObjectId().toHexString() } })).status, 409);
    for (const id of [clientId, adminId]) assert.equal((await adminPatch(`managers/${id}`, { active: false })).status, 404);

    ({ manager } = await json('admin/managers', { cookie: admin, body: payload }, 201));
    assert.equal(manager.centerId, centerA.id);
    assert.equal(manager.activationRequired, true);
    assert.ok(Date.parse(manager.activationExpiresAt) > Date.now());
    assert.equal((await send('admin/managers', { cookie: admin, body: { ...payload, activationDigest: invitation().digest } })).status, 409);
    assert.equal((await send('admin/managers', { cookie: admin, body: { ...payload, email: 'doublon@example.test' } })).status, 409);
    const account = await User.findById(manager.id).select('+passwordHash +activationDigest');
    assert.equal(account.passwordHash, undefined);
    assert.equal(account.activationDigest, firstInvitation.digest);
    assert.equal((await login(managerEmail, managerPassword)).status, 401);
    const list = await json('admin/managers', { cookie: admin });
    const combined = JSON.stringify([manager, list]);
    assert.doesNotMatch(combined, /activationDigest|passwordHash|credentialVersion/);
    assert.ok(!combined.includes(firstInvitation.token) && !combined.includes(firstInvitation.digest));
    const { centers } = await json('admin/centers', { cookie: admin });
    assert.equal(centers.find(({ id }) => id === centerA.id).managers.length, 2);
    assert.equal((await send(`admin/managers/${manager.id}/activation`, { cookie: legacy, body: { activationDigest: invitation().digest } })).status, 403);
    assert.equal((await adminPatch(`managers/${manager.id}`, { role: 'admin' })).status, 400);
  });

  await t.test('activation expirante, renouvelable et utilisable une seule fois', async () => {
    await User.updateOne({ _id: manager.id }, { $set: { activationExpiresAt: new Date(0) } });
    assert.equal((await activate(firstInvitation.token)).status, 400);
    const second = invitation();
    const third = invitation();
    for (const invite of [second, third]) {
      const response = await send(`admin/managers/${manager.id}/activation`, { cookie: admin, body: { activationDigest: invite.digest } });
      assert.equal(response.status, 200);
      assert.ok(!(await response.text()).includes(invite.digest));
    }
    assert.equal((await activate(second.token)).status, 400);
    assert.equal((await send('auth/activate-manager', { from: 'https://autre.example.test', body: { token: third.token, password: managerPassword } })).status, 403);
    assert.equal((await activate(third.token, 'trop-court')).status, 400);
    const results = await Promise.all([activate(third.token), activate(third.token)]);
    assert.deepEqual(results.map(({ status }) => status).sort(), [204, 400]);
    assert.equal((await activate(third.token)).status, 400);
    const stored = await User.findById(manager.id).select('+passwordHash +activationDigest');
    assert.equal(stored.activationRequired, false);
    assert.equal(stored.activationDigest, undefined);
    assert.equal(stored.activationExpiresAt, undefined);
    assert.ok(await verifyPassword(managerPassword, stored.passwordHash));
    assert.equal((await send(`admin/managers/${manager.id}/activation`, { cookie: admin, body: { activationDigest: invitation().digest } })).status, 409);
    const response = await login(managerEmail, managerPassword);
    assert.equal(response.status, 200);
    managerCookie = cookieFrom(response);
  });

  await t.test('les réservations restent cloisonnées par centre et par propriétaire', async () => {
    await seedServices();
    const service = await Service.findOne({ slug: 'lavage-auto' });
    const packageId = service.packages[0].id;
    const { vehicle } = await json('vehicles', { cookie: client, body: { make: 'Toyota', model: 'Corolla', year: 2022, plate: 'ADMIN-101' } }, 201);
    const nextDay = new Date(Date.parse(bookingDateRange().min) + 86400000).toISOString().slice(0, 10);
    const query = new URLSearchParams({ serviceId: service.id, packageId, date: nextDay });
    const payload = { vehicleId: vehicle.id, serviceId: service.id, packageId };
    const available = async (id) => (await json(`service-centers/${id}/availability?${query}`, { cookie: client })).slots;
    ({ booking: firstBooking } = await json('bookings', {
      cookie: client, body: { ...payload, centerId: centerA.id, startsAt: (await available(centerA.id))[0].startsAt },
    }, 201));
    ({ booking: secondBooking } = await json('bookings', {
      cookie: client, body: { ...payload, centerId: centerB.id, startsAt: (await available(centerB.id)).at(-1).startsAt },
    }, 201));
    await Booking.updateOne({ _id: firstBooking.id }, { $set: { lane: 2 } });
    assert.equal((await adminPatch(`centers/${centerA.id}`, { capacity: 1 })).status, 409);
    assert.deepEqual((await json('manager/bookings', { cookie: managerCookie })).bookings.map(({ id }) => id), [firstBooking.id]);
    assert.equal((await send(`manager/bookings/${secondBooking.id}`, { cookie: managerCookie })).status, 404);
    assert.equal((await send(`manager/bookings/${secondBooking.id}/status`, {
      cookie: managerCookie, method: 'PATCH', body: { status: 'vehicle_received' },
    })).status, 404);
    assert.equal((await send(`bookings/${secondBooking.id}`, { cookie: managerCookie })).status, 403);
    assert.equal((await send(`manager/bookings/${firstBooking.id}`, { cookie: client })).status, 403);

    const before = (await available(centerA.id)).at(-1).startsAt;
    assert.equal((await adminPatch(`centers/${centerA.id}`, { active: false, name: 'Centre Sud historique' })).status, 200);
    assert.ok(!(await json(`service-centers?${query}`, { cookie: client })).centers.some(({ id }) => id === centerA.id));
    assert.equal((await send(`service-centers/${centerA.id}/availability?${query}`, { cookie: client })).status, 404);
    assert.equal((await send('bookings', { cookie: client, body: { ...payload, centerId: centerA.id, startsAt: before } })).status, 404);
    assert.equal((await json(`bookings/${firstBooking.id}`, { cookie: client })).booking.centerName, firstBooking.centerName);
    assert.equal((await json(`manager/bookings/${firstBooking.id}`, { cookie: managerCookie })).readOnly, true);
    assert.equal((await send(`manager/bookings/${firstBooking.id}/status`, {
      cookie: managerCookie, method: 'PATCH', body: { status: 'vehicle_received' },
    })).status, 403);
    assert.equal((await adminPatch(`centers/${centerA.id}`, { active: true })).status, 200);
    assert.ok((await json(`service-centers?${query}`, { cookie: client })).centers.some(({ id }) => id === centerA.id));
    assert.equal(await Booking.countDocuments(), 2);
  });

  await t.test('réaffectation, désactivation et réactivation invalident les sessions précédentes', async () => {
    const reassigned = await adminPatch(`managers/${manager.id}`, { centerId: centerB.id });
    assert.equal(reassigned.status, 200);
    assert.equal((await reassigned.json()).manager.centerId, centerB.id);
    assert.equal((await send('auth/me', { cookie: managerCookie })).status, 401);
    assert.equal((await send(`manager/bookings/${firstBooking.id}/status`, {
      cookie: managerCookie, method: 'PATCH', body: { status: 'vehicle_received' },
    })).status, 401);
    const signedIn = await login(managerEmail, managerPassword);
    assert.equal(signedIn.status, 200);
    managerCookie = cookieFrom(signedIn);
    assert.deepEqual((await json('manager/bookings', { cookie: managerCookie })).bookings.map(({ id }) => id), [secondBooking.id]);
    assert.equal((await send(`manager/bookings/${firstBooking.id}`, { cookie: managerCookie })).status, 404);
    trackingTime = Date.parse(secondBooking.startsAt);
    assert.equal((await send(`manager/bookings/${secondBooking.id}/status`, {
      cookie: managerCookie, method: 'PATCH', body: { status: 'vehicle_received' },
    })).status, 200);
    assert.equal((await adminPatch(`managers/${manager.id}`, { active: false })).status, 200);
    assert.equal((await login(managerEmail, managerPassword)).status, 401);
    assert.equal((await send('notifications', { cookie: managerCookie })).status, 401);
    assert.equal((await adminPatch(`managers/${manager.id}`, { active: true })).status, 200);
    assert.equal((await send('auth/me', { cookie: managerCookie })).status, 401);
    assert.equal((await login(managerEmail, managerPassword)).status, 200);
  });

  await t.test('réaffecter ou désactiver un gestionnaire en attente révoque son lien', async () => {
    const pending = invitation();
    const { manager: invitee } = await json('admin/managers', { cookie: admin, body: {
      fullName: 'Compte en attente', email: 'attente@example.test', centerId: centerA.id, activationDigest: pending.digest,
    } }, 201);
    const moved = await adminPatch(`managers/${invitee.id}`, { centerId: centerB.id });
    assert.equal(moved.status, 200);
    assert.equal((await moved.json()).manager.activationExpiresAt, null);
    assert.equal((await activate(pending.token)).status, 400);
    const replacement = invitation();
    assert.equal((await send(`admin/managers/${invitee.id}/activation`, {
      cookie: admin, body: { activationDigest: replacement.digest },
    })).status, 200);
    assert.equal((await adminPatch(`managers/${invitee.id}`, { active: false })).status, 200);
    assert.equal((await adminPatch(`managers/${invitee.id}`, { active: true })).status, 200);
    assert.equal((await activate(replacement.token)).status, 400);
  });

  await t.test('les sessions émises avant un changement de rôle perdent leur accès', async () => {
    await User.updateOne({ email: legacyEmail }, { $set: { role: 'admin' } });
    assert.equal((await send('admin/dashboard', { cookie: legacy })).status, 401);
    await User.updateOne({ _id: adminId }, { $set: { role: 'client' } });
    assert.equal((await send('admin/dashboard', { cookie: admin })).status, 401);
  });
});
