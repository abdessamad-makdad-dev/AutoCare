import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { test } from 'node:test';
import mongoose from 'mongoose';
import { createApp } from '../src/app.js';
import { createSessionConfig } from '../src/auth/session.js';
import { seedCenters } from '../src/bookings/seed.js';
import { Booking } from '../src/models/booking.js';
import { Service } from '../src/models/service.js';
import { ServiceCenter } from '../src/models/service-center.js';
import { User } from '../src/models/user.js';
import { seedServices } from '../src/services/seed.js';

test('réservations authentifiées et capacité MongoDB', async (t) => {
  const uri = process.env.TEST_MONGODB_URI || process.env.MONGODB_URI;
  assert.ok(uri, 'Configurez TEST_MONGODB_URI ou MONGODB_URI.');
  await mongoose.connect(uri, { dbName: `autocare_booking_test_${randomUUID().replaceAll('-', '')}`, serverSelectionTimeoutMS: 5000 });
  const origin = 'http://127.0.0.1:5173';
  const secret = randomBytes(32).toString('hex');
  let server;
  let base;
  t.after(async () => {
    try {
      if (server?.listening) await new Promise((resolve) => server.close(resolve));
      await mongoose.connection.dropDatabase();
    } finally { await mongoose.disconnect(); }
  });

  async function start() {
    const sessions = await createSessionConfig({ connection: mongoose.connection, secret, secure: false });
    server = createApp({ allowedOrigins: new Set([origin]), sessions, secure: false }).listen(0, '127.0.0.1');
    await once(server, 'listening');
    base = `http://127.0.0.1:${server.address().port}/api`;
  }

  function send(path, { cookie, body } = {}) {
    const headers = { Origin: origin };
    if (cookie) headers.Cookie = cookie;
    if (body !== undefined) Object.assign(headers, { 'Content-Type': 'application/json', 'X-AutoCare-Request': '1' });
    return fetch(`${base}/${path}`, { method: body === undefined ? 'GET' : 'POST', headers, body: JSON.stringify(body) });
  }

  async function account(name) {
    const registration = await send('auth/register', { body: { fullName: `Client ${name}`, email: `${name}@example.test`, password: randomBytes(18).toString('hex') } });
    assert.equal(registration.status, 201);
    return registration.headers.get('set-cookie').split(';')[0];
  }

  async function makeVehicle(cookie, plate) {
    const response = await send('vehicles', { cookie, body: { make: 'Toyota', model: 'Corolla', year: 2022, plate } });
    assert.equal(response.status, 201);
    return (await response.json()).vehicle.id;
  }

  await Promise.all([seedServices(), seedCenters(), Booking.createIndexes(), User.createIndexes()]);
  await start();
  const owner = await account('camille');
  const other = await account('alex');
  const vehicleId = await makeVehicle(owner, 'DEMO-101');
  const otherVehicle = await makeVehicle(other, 'DEMO-102');
  const extraVehicle = await makeVehicle(owner, 'DEMO-103');
  const service = await Service.findOne({ slug: 'lavage-auto' });
  const formula = service.packages[0];
  const query = new URLSearchParams({ serviceId: service.id, packageId: formula.id });
  const centerResponse = await send(`service-centers?${query}`, { cookie: owner });
  assert.equal(centerResponse.status, 200);
  const { centers, dateRange } = await centerResponse.json();
  const first = centers.find(({ name }) => name === 'AutoCare Casablanca Centre');
  const second = centers.find(({ name }) => name === 'AutoCare Casablanca Ouest');
  const next = new Date(Date.parse(dateRange.min) + 2 * 86400000);
  if (next.getUTCDay() === 0) next.setUTCDate(next.getUTCDate() + 1);
  const date = next.toISOString().slice(0, 10);
  const availability = (id, day = date) => send(`service-centers/${id}/availability?${query}&date=${day}`, { cookie: owner });
  const open = await availability(first.id);
  assert.equal(open.status, 200);
  const { slots } = await open.json();
  assert.ok(slots.length > 12);
  const baseBody = { vehicleId, serviceId: service.id, packageId: formula.id, centerId: first.id, startsAt: slots[1].startsAt };
  let booking;

  await t.test('inscription réelle d’une réservation et tarif enregistré côté serveur', async () => {
    assert.equal((await send('bookings', { body: baseBody })).status, 401);
    const corrupt = await send('bookings', { cookie: owner, body: { ...baseBody, owner: 'autre', status: 'paid', priceMad: 1 } });
    assert.equal(corrupt.status, 400);
    const stale = await send('bookings', { cookie: owner, body: { ...baseBody, expectedPriceMad: 1 } });
    assert.equal(stale.status, 409);
    assert.equal((await stale.json()).code, 'price_changed');
    const requestId = randomUUID();
    const response = await send('bookings', { cookie: owner, body: { ...baseBody, requestId, expectedPriceMad: formula.priceMad } });
    assert.equal(response.status, 201);
    ({ booking } = await response.json());
    assert.equal(booking.priceMad, formula.priceMad);
    assert.equal(booking.status, 'confirmed');
    assert.equal(booking.paymentMethod, 'on-site');
    assert.equal(booking.vehiclePlate, 'DEMO-101');
    const replay = await send('bookings', { cookie: owner, body: { ...baseBody, requestId } });
    assert.equal(replay.status, 200);
    assert.equal((await replay.json()).booking.id, booking.id);
    assert.equal((await send('bookings', { cookie: owner, body: { ...baseBody, requestId, startsAt: slots[2].startsAt } })).status, 409);
  });

  await t.test('dates, formule, centre et propriété contrôlés par le serveur', async () => {
    assert.equal(centers.length, 2);
    const unsupportedCenter = await ServiceCenter.findOne({ slug: 'rabat-centre-demo' });
    assert.equal((await availability(unsupportedCenter.id)).status, 404);
    assert.equal((await send('bookings', { cookie: owner, body: { ...baseBody, centerId: unsupportedCenter.id } })).status, 404);
    assert.equal((await availability(first.id, '2026-02-30')).status, 400);
    assert.equal((await availability(first.id, '2099-10-01')).status, 400);
    for (const startsAt of ['2026-02-30T10:00:00Z', 'hier', '2000-01-01T09:00:00Z']) {
      assert.equal((await send('bookings', { cookie: owner, body: { ...baseBody, startsAt } })).status, 400);
    }
    const invalidFormula = new mongoose.Types.ObjectId().toHexString();
    assert.equal((await send('bookings', { cookie: owner, body: { ...baseBody, packageId: invalidFormula } })).status, 404);
    assert.equal((await send('bookings', { cookie: other, body: { ...baseBody, startsAt: slots[4].startsAt } })).status, 404);
    const available = await availability(first.id);
    assert.ok(!(await available.json()).slots.some(({ startsAt }) => startsAt === slots[1].startsAt || startsAt === slots[2].startsAt));
    assert.equal((await send('bookings', { cookie: other, body: { ...baseBody, vehicleId: otherVehicle, startsAt: slots[2].startsAt } })).status, 409);
    const vehicleOverlap = await send('bookings', { cookie: owner, body: { ...baseBody, centerId: second.id, startsAt: slots[1].startsAt } });
    assert.equal(vehicleOverlap.status, 409);
    assert.equal((await vehicleOverlap.json()).code, 'vehicle_unavailable');
  });

  await t.test('écritures concurrentes sans chevauchement et capacité de deux postes', async () => {
    const attempts = await Promise.all([
      send('bookings', { cookie: owner, body: { ...baseBody, startsAt: slots[4].startsAt } }),
      send('bookings', { cookie: other, body: { ...baseBody, vehicleId: otherVehicle, startsAt: slots[5].startsAt } }),
    ]);
    assert.deepEqual(attempts.map(({ status }) => status).sort(), [201, 409]);

    const startsAt = slots[9].startsAt;
    const capacity = await Promise.all([vehicleId, extraVehicle, otherVehicle].map((candidate, index) => send('bookings', {
      cookie: index === 2 ? other : owner, body: { ...baseBody, centerId: second.id, vehicleId: candidate, startsAt },
    })));
    assert.deepEqual(capacity.map(({ status }) => status).sort(), [201, 201, 409]);
    assert.equal(await Booking.countDocuments({ center: second.id, startsAt }), 2);
  });

  await t.test('historique privé et persistant après redémarrage de l’API', async () => {
    await Service.updateOne({ _id: service._id }, { $set: { 'packages.0.priceMad': formula.priceMad + 10 } });
    await new Promise((resolve) => server.close(resolve));
    await start();
    const response = await send(`bookings/${booking.id}`, { cookie: owner });
    assert.equal(response.status, 200);
    assert.equal((await response.json()).booking.priceMad, formula.priceMad);
    const owned = await send('bookings', { cookie: owner });
    assert.ok((await owned.json()).bookings.some(({ id }) => id === booking.id));
    const privateList = await send('bookings', { cookie: other });
    assert.ok(!(await privateList.json()).bookings.some(({ id }) => id === booking.id));
    assert.equal((await send(`bookings/${booking.id}`, { cookie: other })).status, 404);
  });
});
