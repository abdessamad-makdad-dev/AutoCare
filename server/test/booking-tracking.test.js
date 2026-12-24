import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { test } from 'node:test';
import mongoose from 'mongoose';
import { createApp } from '../src/app.js';
import { createSessionConfig } from '../src/auth/session.js';
import { seedCenters } from '../src/bookings/seed.js';
import { createDemoManager } from '../src/bookings/seed-manager.js';
import { Booking } from '../src/models/booking.js';
import { Notification } from '../src/models/notification.js';
import { Service } from '../src/models/service.js';
import { ServiceCenter } from '../src/models/service-center.js';
import { User } from '../src/models/user.js';
import { seedServices } from '../src/services/seed.js';
import { flushNotificationOutbox } from '../src/notifications/delivery.js';

test('suivi des prestations et autorisation par centre', async (t) => {
  const uri = process.env.TEST_MONGODB_URI || process.env.MONGODB_URI;
  assert.ok(uri, 'Configurez TEST_MONGODB_URI ou MONGODB_URI.');
  const dbName = `autocare_tracking_${randomUUID().replaceAll('-', '')}`;
  await mongoose.connect(uri, { dbName, serverSelectionTimeoutMS: 5000 });

  const origin = 'http://127.0.0.1:5173';
  const secret = randomBytes(32).toString('hex');
  let server;
  let base;
  let trackingTime;
  t.after(async () => {
    try {
      if (server?.listening) await new Promise((resolve) => server.close(resolve));
      assert.equal(mongoose.connection.name, dbName);
      await mongoose.connection.dropDatabase();
    } finally { await mongoose.disconnect(); }
  });

  async function start() {
    const sessions = await createSessionConfig({ connection: mongoose.connection, secret, secure: false });
    server = createApp({ allowedOrigins: new Set([origin]), sessions, secure: false, bookingNow: () => trackingTime ?? Date.now() })
      .listen(0, '127.0.0.1');
    await once(server, 'listening');
    base = `http://127.0.0.1:${server.address().port}/api`;
  }

  function send(path, { cookie, body, method = body ? 'POST' : 'GET' } = {}) {
    const headers = { Origin: origin };
    if (cookie) headers.Cookie = cookie;
    if (body) Object.assign(headers, { 'Content-Type': 'application/json', 'X-AutoCare-Request': '1' });
    return fetch(`${base}/${path}`, { method, headers, body: JSON.stringify(body) });
  }

  async function register(email, spoof = {}) {
    const response = await send('auth/register', { body: { fullName: 'Client Test', email, password: randomBytes(18).toString('hex'), ...spoof } });
    assert.equal(response.status, 201);
    return { cookie: response.headers.get('set-cookie').split(';')[0], user: (await response.json()).user };
  }

  async function signInManager(manager) {
    const response = await send('auth/login', { body: { email: manager.email, password: manager.password } });
    assert.equal(response.status, 200);
    assert.equal((await response.json()).user.role, 'manager');
    return response.headers.get('set-cookie').split(';')[0];
  }

  await Promise.all([seedServices(), seedCenters(), Booking.createIndexes(), Notification.createIndexes(), User.createIndexes()]);
  const [center, otherCenter, service] = await Promise.all([
    ServiceCenter.findOne({ slug: 'casablanca-centre-demo' }),
    ServiceCenter.findOne({ slug: 'casablanca-ouest-demo' }),
    Service.findOne({ slug: 'lavage-auto' }),
  ]);
  const [manager, otherManager] = await Promise.all([
    createDemoManager(center.slug, 'manager@example.test'),
    createDemoManager(otherCenter.slug, 'other-manager@example.test'),
  ]);
  await start();
  const owner = await register('owner@example.test', { managedCenter: center.id, role: 'manager' });
  const stranger = await register('stranger@example.test');
  const managerCookie = await signInManager(manager);
  const otherManagerCookie = await signInManager(otherManager);
  const vehicleResponse = await send('vehicles', { cookie: owner.cookie, body: { make: 'Toyota', model: 'Corolla', year: 2022, plate: 'SUIVI-101' } });
  assert.equal(vehicleResponse.status, 201);
  const vehicle = (await vehicleResponse.json()).vehicle;
  const query = new URLSearchParams({ serviceId: service.id, packageId: service.packages[0].id });

  const centres = await send(`service-centers?${query}`, { cookie: owner.cookie });
  const { dateRange } = await centres.json();
  const day = new Date(Date.parse(dateRange.min) + 2 * 86_400_000);
  if (day.getUTCDay() === 0) day.setUTCDate(day.getUTCDate() + 1);
  const date = day.toISOString().slice(0, 10);

  async function reserve(centerId, slotIndex = 0) {
    const response = await send(`service-centers/${centerId}/availability?${query}&date=${date}`, { cookie: owner.cookie });
    assert.equal(response.status, 200);
    const { slots } = await response.json();
    const result = await send('bookings', { cookie: owner.cookie, body: {
      vehicleId: vehicle.id, centerId, startsAt: slots[slotIndex].startsAt, serviceId: service.id, packageId: service.packages[0].id,
    } });
    assert.equal(result.status, 201);
    return (await result.json()).booking;
  }

  const booking = await reserve(center.id);
  // Make an existing reservation from the first release, before a journal was stored.
  const legacy = await reserve(otherCenter.id, 4);
  await Booking.updateOne({ _id: legacy.id }, { $unset: { statusHistory: 1 } });
  const managerPath = `manager/bookings/${booking.id}`;
  const ownerPath = `bookings/${booking.id}`;
  const change = (cookie, status, path = managerPath) => send(`${path}/status`, { cookie, method: 'PATCH', body: { status } });
  const inbox = async (cookie) => (await send('notifications', { cookie })).json();
  const mark = (cookie, suffix) => send(`notifications/${suffix}`, { cookie, method: 'PATCH', body: {} });

  await t.test('notifications de réservation, compteur et accès isolés', async () => {
    assert.equal((await send('notifications')).status, 401);
    const client = await inbox(owner.cookie);
    assert.equal(client.unreadCount, 2);
    assert.ok(client.notifications.every(({ title }) => title === 'Réservation confirmée'));
    const staff = await inbox(managerCookie);
    assert.equal(staff.unreadCount, 1);
    assert.equal(staff.notifications[0].bookingId, booking.id);
    assert.equal(staff.notifications[0].title, 'Nouvelle réservation');
    assert.deepEqual((await inbox(otherManagerCookie)).notifications.map(({ bookingId }) => bookingId), [legacy.id]);
    assert.deepEqual(await inbox(stranger.cookie), { notifications: [], unreadCount: 0 });
    const id = client.notifications[0].id;
    assert.equal((await mark(stranger.cookie, `${id}/read`)).status, 404);
    assert.equal((await mark(otherManagerCookie, `${staff.notifications[0].id}/read`)).status, 404);
    const read = (await (await mark(owner.cookie, `${id}/read`)).json()).notification;
    assert.ok(read.readAt);
    const repeat = (await (await mark(owner.cookie, `${id}/read`)).json()).notification;
    assert.equal(repeat.readAt, read.readAt);
    await Booking.updateOne({ _id: read.bookingId }, { $push: { notificationOutbox: { status: 'confirmed', changedAt: new Date(read.createdAt) } } });
    await flushNotificationOutbox();
    assert.equal((await inbox(owner.cookie)).notifications.find((item) => item.id === id).readAt, read.readAt);
    const count = await send('notifications/unread-count', { cookie: owner.cookie });
    assert.equal((await count.json()).unreadCount, 1);
    assert.equal((await inbox(owner.cookie)).notifications.length, 2);
  });

  await t.test('données des dashboards issues des réservations et du garage du compte', async () => {
    const dashboard = async (cookie) => (await send('dashboard', { cookie })).json();
    const client = await dashboard(owner.cookie);
    assert.equal(client.vehicles, 1);
    assert.equal(client.reservations, 2);
    assert.equal(client.next.id, booking.id);
    assert.equal((await dashboard(stranger.cookie)).reservations, 0);
    assert.deepEqual((await dashboard(managerCookie)).appointments.map(({ id }) => id), [booking.id]);
    assert.deepEqual((await dashboard(otherManagerCookie)).appointments.map(({ id }) => id), [legacy.id]);
  });

  await t.test('lecture client, confidentialité et refus de promotion publique', async () => {
    assert.equal(owner.user.role, undefined);
    await assert.rejects(createDemoManager(center.slug, owner.user.email), /déjà utilisée/);
    assert.equal((await User.findById(owner.user.id)).managedCenter, undefined);
    assert.equal((await send(ownerPath, { cookie: stranger.cookie })).status, 404);
    const response = await send(ownerPath, { cookie: owner.cookie });
    assert.equal(response.status, 200);
    const detail = (await response.json()).booking;
    assert.equal(detail.status, 'confirmed');
    assert.equal(detail.statusHistory[0].actorRole, 'client');
    assert.ok(detail.statusHistory[0].changedAt);
    assert.equal(detail.statusHistory[0].actorId, undefined);
    assert.equal((await change(owner.cookie, 'vehicle_received')).status, 403);
    assert.equal((await change(undefined, 'vehicle_received')).status, 401);
    assert.equal((await send('manager/bookings', { cookie: owner.cookie })).status, 403);
  });

  await t.test('cloisonnement des listes, lectures et écritures entre centres', async () => {
    const response = await send('manager/bookings', { cookie: managerCookie });
    assert.deepEqual((await response.json()).bookings.map(({ id }) => id), [booking.id]);
    assert.equal((await send(managerPath, { cookie: otherManagerCookie })).status, 404);
    assert.equal((await change(otherManagerCookie, 'vehicle_received')).status, 404);
    assert.equal((await send(ownerPath, { cookie: managerCookie })).status, 403);
    assert.equal((await send(`manager/bookings/${legacy.id}`, { cookie: managerCookie })).status, 404);
  });

  await t.test('suivi bloqué avant le jour local, disponible le jour même avant l’heure prévue', async () => {
    const scheduled = Date.parse(booking.startsAt);
    trackingTime = scheduled - 86_400_000;
    const before = await send(managerPath, { cookie: managerCookie });
    assert.equal((await before.json()).beforeBookingDay, true);
    const declined = await change(managerCookie, 'vehicle_received');
    assert.equal(declined.status, 409);
    assert.equal((await declined.json()).code, 'before_booking_day');
    const unchanged = await Booking.findById(booking.id);
    assert.deepEqual(unchanged.statusHistory.map(({ status }) => status), ['confirmed']);
    assert.equal(await Notification.countDocuments({ booking: booking.id, type: 'vehicle_received' }), 0);

    trackingTime = scheduled - 30 * 60_000;
    const available = await send(managerPath, { cookie: managerCookie });
    assert.equal((await available.json()).beforeBookingDay, undefined);
  });

  await t.test('transition autorisée, identité du gestionnaire et validation stricte', async () => {
    assert.equal((await change(managerCookie, 'in_progress')).status, 409);
    assert.equal((await change(managerCookie, 'inconnu')).status, 400);
    const tampered = await send(`${managerPath}/status`, { cookie: managerCookie, method: 'PATCH', body: { status: 'vehicle_received', actorId: otherManager.id } });
    assert.equal(tampered.status, 400);
    const moved = await change(managerCookie, 'vehicle_received');
    assert.equal(moved.status, 200);
    const detail = (await moved.json()).booking;
    assert.equal(detail.status, 'vehicle_received');
    assert.equal(detail.statusHistory[1].actorId, manager.id);
    assert.equal(detail.statusHistory[1].actorName, 'Gestionnaire de démonstration');
    assert.equal(Date.parse(detail.statusHistory[1].changedAt), trackingTime);
    assert.ok(trackingTime < Date.parse(booking.startsAt));
    trackingTime -= 1;
    assert.equal((await change(managerCookie, 'in_progress')).status, 409);
    trackingTime += 1;
    assert.equal((await change(managerCookie, 'confirmed')).status, 409);
    const ownerDetail = (await (await send(ownerPath, { cookie: owner.cookie })).json()).booking;
    assert.equal(ownerDetail.status, 'vehicle_received');
    assert.equal(ownerDetail.statusHistory[1].actorId, undefined);
  });

  await t.test('deux écritures concurrentes produisent un seul événement', async () => {
    const write = t.mock.method(Notification, 'bulkWrite', async () => { throw new Error('Simulation indisponibilité notifications'); });
    let attempts;
    try { attempts = await Promise.all([change(managerCookie, 'in_progress'), change(managerCookie, 'in_progress')]); }
    finally { write.mock.restore(); }
    assert.deepEqual(attempts.map(({ status }) => status).sort(), [200, 409]);
    const persisted = await Booking.findById(booking.id).select('+notificationOutbox');
    assert.deepEqual(persisted.statusHistory.map(({ status }) => status), ['confirmed', 'vehicle_received', 'in_progress']);
    assert.deepEqual(persisted.notificationOutbox.map(({ status }) => status), ['in_progress']);
    assert.equal(await Notification.countDocuments({ booking: booking.id, type: 'in_progress' }), 0);
    await Promise.all([flushNotificationOutbox(), flushNotificationOutbox()]);
    await flushNotificationOutbox();
    assert.equal(await Notification.countDocuments({ booking: booking.id, type: 'in_progress' }), 1);
    assert.equal((await Booking.findById(booking.id).select('+notificationOutbox')).notificationOutbox.length, 0);
  });

  await t.test('historique des anciennes réservations et persistance du cycle terminé', async () => {
    const response = await change(otherManagerCookie, 'vehicle_received', `manager/bookings/${legacy.id}`);
    assert.equal(response.status, 200);
    const restored = (await response.json()).booking.statusHistory;
    assert.deepEqual(restored.map(({ status }) => status), ['confirmed', 'vehicle_received']);
    assert.equal(restored[0].actorId, owner.user.id);
    assert.equal((await change(managerCookie, 'quality_check')).status, 200);
    assert.equal((await change(managerCookie, 'completed')).status, 200);
    assert.equal((await change(managerCookie, 'completed')).status, 409);
    await new Promise((resolve) => server.close(resolve));
    await start();
    const detail = (await (await send(managerPath, { cookie: managerCookie })).json()).booking;
    assert.deepEqual(detail.statusHistory.map(({ status }) => status), ['confirmed', 'vehicle_received', 'in_progress', 'quality_check', 'completed']);
    assert.ok(detail.statusHistory.every(({ changedAt, actorId }) => changedAt && actorId));
    assert.equal(detail.status, 'completed');
    const notifications = (await inbox(owner.cookie)).notifications.filter(({ bookingId }) => bookingId === booking.id);
    assert.deepEqual(notifications.map(({ type }) => type).sort(), ['completed', 'confirmed', 'in_progress', 'quality_check', 'vehicle_received']);
    assert.equal((await inbox(managerCookie)).notifications.length, 1);
    const readAll = await mark(owner.cookie, 'read-all');
    assert.deepEqual(await readAll.json(), { unreadCount: 0 });
    assert.ok((await inbox(owner.cookie)).notifications.every(({ readAt }) => readAt));
    assert.equal((await inbox(managerCookie)).unreadCount, 1);
  });

  await t.test('les préférences désactivent les nouveaux événements pour le compte concerné', async () => {
    const update = (cookie, body) => send('account/preferences', { cookie, body, method: 'PATCH' });
    assert.equal((await update(owner.cookie, { tracking: false, booking: false })).status, 200);
    assert.equal((await update(managerCookie, { booking: false })).status, 200);
    assert.equal((await change(otherManagerCookie, 'in_progress', `manager/bookings/${legacy.id}`)).status, 200);
    assert.equal(await Notification.countDocuments({ booking: legacy.id, type: 'in_progress' }), 0);
    const another = await reserve(center.id);
    assert.equal(await Notification.countDocuments({ booking: another.id, type: 'confirmed' }), 0);
  });

  await t.test('la restitution respecte le rôle, le centre et les étapes', async () => {
    for (const status of ['ready_for_pickup', 'vehicle_returned']) {
      assert.equal((await change(owner.cookie, status)).status, 403);
      assert.equal((await change(otherManagerCookie, status)).status, 404);
      assert.equal((await change(undefined, status)).status, 401);
    }
    assert.equal((await change(managerCookie, 'vehicle_returned')).status, 409);
    const legacyPath = `manager/bookings/${legacy.id}`;
    assert.equal((await change(otherManagerCookie, 'ready_for_pickup', legacyPath)).status, 409);
    const forged = await send(`${managerPath}/status`, {
      cookie: managerCookie, method: 'PATCH', body: { status: 'ready_for_pickup', changedAt: '2000-01-01T10:00:00Z' },
    });
    assert.equal(forged.status, 400);
    assert.equal((await Booking.findById(booking.id)).status, 'completed');
  });

  await t.test('véhicule prêt, audit unique et avis privé relivré après une panne', async () => {
    const previous = (await (await send(managerPath, { cookie: managerCookie })).json()).booking.statusHistory;
    const write = t.mock.method(Notification, 'bulkWrite', async () => { throw new Error('Simulation indisponibilité avis de récupération'); });
    let attempts;
    try { attempts = await Promise.all([change(managerCookie, 'ready_for_pickup'), change(managerCookie, 'ready_for_pickup')]); }
    finally { write.mock.restore(); }
    assert.deepEqual(attempts.map(({ status }) => status), [200, 200]);
    const [first, second] = await Promise.all(attempts.map((response) => response.json()));
    assert.deepEqual(first, second);
    assert.equal(first.booking.status, 'ready_for_pickup');
    assert.equal(first.booking.returnedAt, undefined);
    assert.deepEqual(first.booking.statusHistory.slice(0, -1), previous);
    const event = first.booking.statusHistory.at(-1);
    assert.equal(event.status, 'ready_for_pickup');
    assert.equal(event.actorId, manager.id);
    assert.equal(event.actorRole, 'manager');
    assert.ok(event.actorName);
    assert.equal(Date.parse(event.changedAt), trackingTime);
    const pending = await Booking.findById(booking.id).select('+notificationOutbox');
    assert.deepEqual(pending.notificationOutbox.map(({ status }) => status), ['ready_for_pickup']);
    assert.equal(await Notification.countDocuments({ booking: booking.id, type: 'ready_for_pickup' }), 0);

    await Promise.all([flushNotificationOutbox(), flushNotificationOutbox()]);
    const ready = (await inbox(owner.cookie)).notifications.find(({ type }) => type === 'ready_for_pickup');
    assert.equal(ready.bookingId, booking.id);
    assert.equal(ready.title, 'Votre véhicule est prêt !');
    assert.ok(ready.message.includes(center.name));
    assert.ok(!ready.message.includes(vehicle.plate));
    assert.equal(ready.createdAt, event.changedAt);
    for (const cookie of [managerCookie, otherManagerCookie, stranger.cookie]) {
      assert.ok(!(await inbox(cookie)).notifications.some(({ type }) => type === 'ready_for_pickup'));
      assert.equal((await mark(cookie, `${ready.id}/read`)).status, 404);
    }
    const read = (await (await mark(owner.cookie, `${ready.id}/read`)).json()).notification;
    assert.ok(read.readAt);
    const replay = await change(managerCookie, 'ready_for_pickup');
    assert.equal(replay.status, 200);
    assert.deepEqual(await replay.json(), first);
    const stored = await Notification.find({ booking: booking.id, type: 'ready_for_pickup' });
    assert.equal(stored.length, 1);
    assert.equal(stored[0].recipient.toString(), owner.user.id);
    assert.equal(stored[0].readAt.toISOString(), read.readAt);
    assert.equal((await Booking.findById(booking.id).select('+notificationOutbox')).notificationOutbox.length, 0);

    const clientDashboard = await (await send('dashboard', { cookie: owner.cookie })).json();
    assert.deepEqual(clientDashboard.readyForPickup.map(({ id }) => id), [booking.id]);
    const managerDashboard = await (await send('dashboard', { cookie: managerCookie })).json();
    assert.deepEqual([managerDashboard.counts.completed, managerDashboard.counts.readyForPickup, managerDashboard.counts.returned], [1, 1, 0]);
  });

  await t.test('restitution finale, date et gestionnaire conservés en concurrence', async () => {
    await ServiceCenter.updateOne({ _id: center.id }, { $set: { active: false } });
    try {
      assert.equal((await change(managerCookie, 'vehicle_returned')).status, 403);
      assert.equal((await change(managerCookie, 'ready_for_pickup')).status, 403);
      assert.equal((await (await send(managerPath, { cookie: managerCookie })).json()).readOnly, true);
    } finally {
      await ServiceCenter.updateOne({ _id: center.id }, { $set: { active: true } });
    }

    const coworker = await createDemoManager(center.slug, 'coworker@example.test');
    const coworkerCookie = await signInManager(coworker);
    const before = (await (await send(managerPath, { cookie: managerCookie })).json()).booking.statusHistory;
    const results = await Promise.all([
      change(managerCookie, 'vehicle_returned'), change(coworkerCookie, 'vehicle_returned'),
    ]);
    assert.deepEqual(results.map(({ status }) => status), [200, 200]);
    const [first, second] = await Promise.all(results.map((response) => response.json()));
    assert.deepEqual(first, second);
    const returned = first.booking;
    assert.equal(returned.status, 'vehicle_returned');
    assert.deepEqual(returned.statusHistory.slice(0, -1), before);
    const event = returned.statusHistory.at(-1);
    assert.equal(event.status, 'vehicle_returned');
    assert.ok([manager.id, coworker.id].includes(event.actorId));
    assert.equal(event.actorRole, 'manager');
    assert.equal(returned.returnedAt, event.changedAt);
    assert.equal(Date.parse(returned.returnedAt), trackingTime);
    assert.equal(await Notification.countDocuments({ booking: booking.id, type: 'vehicle_returned' }), 0);
    assert.equal((await change(coworkerCookie, 'ready_for_pickup')).status, 409);
    assert.equal((await change(managerCookie, 'completed')).status, 409);
    const replay = await change(managerCookie, 'vehicle_returned');
    assert.equal(replay.status, 200);
    assert.deepEqual((await replay.json()).booking, returned);

    const clientDetail = (await (await send(ownerPath, { cookie: owner.cookie })).json()).booking;
    assert.equal(clientDetail.status, 'vehicle_returned');
    assert.equal(clientDetail.returnedAt, returned.returnedAt);
    assert.equal(clientDetail.statusHistory.at(-1).actorId, undefined);
    assert.equal(clientDetail.statusHistory.at(-1).actorName, undefined);
    const clientDashboard = await (await send('dashboard', { cookie: owner.cookie })).json();
    assert.deepEqual(clientDashboard.readyForPickup, []);
    assert.ok(clientDashboard.recent.some(({ id, status }) => id === booking.id && status === 'vehicle_returned'));
    const managerDashboard = await (await send('dashboard', { cookie: managerCookie })).json();
    assert.deepEqual([managerDashboard.counts.completed, managerDashboard.counts.readyForPickup, managerDashboard.counts.returned], [1, 0, 1]);
    assert.equal((await (await send('dashboard', { cookie: otherManagerCookie })).json()).counts.returned, 0);
  });

  await t.test('une ancienne prestation terminée reste restituable sans modifier les dates connues', async () => {
    const oldBooking = await reserve(otherCenter.id, 12);
    const previous = await Booking.findById(oldBooking.id);
    await Booking.updateOne({ _id: oldBooking.id }, { $set: { status: 'completed' }, $unset: { statusHistory: 1 } });
    const path = `manager/bookings/${oldBooking.id}`;
    assert.equal((await change(otherManagerCookie, 'ready_for_pickup', path)).status, 200);
    const response = await change(otherManagerCookie, 'vehicle_returned', path);
    assert.equal(response.status, 200);
    const { booking: returned } = await response.json();
    assert.deepEqual(returned.statusHistory.map(({ status }) => status), ['confirmed', 'ready_for_pickup', 'vehicle_returned']);
    assert.equal(returned.statusHistory[0].changedAt, previous.createdAt.toISOString());
    assert.equal(returned.statusHistory[0].actorId, owner.user.id);
    assert.equal(returned.statusHistory.at(-1).actorId, otherManager.id);
    assert.ok(returned.returnedAt);
  });
});
