import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { test } from 'node:test';
import mongoose from 'mongoose';
import sharp from 'sharp';
import { createApp } from '../src/app.js';
import { createSessionConfig } from '../src/auth/session.js';
import { Vehicle } from '../src/models/vehicle.js';
import { User } from '../src/models/user.js';

test('gestion et isolation des véhicules dans MongoDB', async (t) => {
  const uri = process.env.TEST_MONGODB_URI || process.env.MONGODB_URI;
  assert.ok(uri, 'Configurez TEST_MONGODB_URI ou MONGODB_URI.');
  const dbName = `autocare_vehicle_test_${randomUUID().replaceAll('-', '')}`;
  await mongoose.connect(uri, { dbName, serverSelectionTimeoutMS: 5000 });
  const origin = 'http://127.0.0.1:5173';
  const secret = randomBytes(32).toString('hex');
  let server;
  let base;
  t.after(async () => {
    try {
      if (server?.listening) await new Promise((resolve) => server.close(resolve));
      await mongoose.connection.dropDatabase();
    } finally {
      await mongoose.disconnect();
    }
  });

  await Promise.all([User.createIndexes(), Vehicle.createIndexes()]);

  async function start() {
    const sessions = await createSessionConfig({ connection: mongoose.connection, secret, secure: false });
    server = createApp({ allowedOrigins: new Set([origin]), sessions, secure: false }).listen(0, '127.0.0.1');
    await once(server, 'listening');
    base = `http://127.0.0.1:${server.address().port}`;
  }

  function send(path, { method = 'GET', cookie, body, requestOrigin = origin, csrf = true } = {}) {
    const headers = { Origin: requestOrigin };
    if (cookie) headers.Cookie = cookie;
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (csrf) headers['X-AutoCare-Request'] = '1';
    return fetch(`${base}${path}`, { method, headers, body: JSON.stringify(body) });
  }

  async function register(email) {
    const { status, headers, json } = await send('/api/auth/register', {
      method: 'POST', body: { fullName: 'Compte de test', email, password: randomBytes(18).toString('hex') },
    }).then(async (response) => ({ status: response.status, headers: response.headers, json: await response.json() }));
    assert.equal(status, 201);
    return { cookie: headers.get('set-cookie').split(';')[0], id: json.user.id };
  }

  await start();
  const owner = await register('proprietaire@example.test');
  const other = await register('autre@example.test');
  const png = await sharp({ create: { width: 2, height: 2, channels: 3, background: '#375c96' } }).png().toBuffer();
  const valid = { make: ' Toyota ', model: ' Corolla ', year: 2022, plate: ' ab-123-cd ', mileage: 0, vehicleType: 'Berline', fuelType: 'Hybride', transmission: 'Automatique', photo: `data:image/png;base64,${png.toString('base64')}` };
  const collection = '/api/vehicles';
  let path;
  let photoUrl;

  await t.test('validation et propriétaire issu de la session', async () => {
    const invalid = await send(collection, { method: 'POST', cookie: owner.cookie, body: { make: ' ', model: [], year: 9999, plate: '?!', mileage: -1, photo: 'data:image/png;base64,YnVn' } });
    assert.equal(invalid.status, 400);
    assert.deepEqual(Object.keys((await invalid.json()).fields).sort(), ['make', 'mileage', 'model', 'photo', 'plate', 'year']);
    assert.equal((await send(collection, { method: 'POST', cookie: owner.cookie, body: { ...valid, owner: other.id } })).status, 400);
    const truncated = `data:image/png;base64,${png.subarray(0, 20).toString('base64')}`;
    const invalidImage = await send(collection, { method: 'POST', cookie: owner.cookie, body: { ...valid, photo: truncated } });
    assert.equal(invalidImage.status, 400);
    assert.ok((await invalidImage.json()).fields.photo);

    const response = await send(collection, { method: 'POST', cookie: owner.cookie, body: valid });
    assert.equal(response.status, 201);
    const { vehicle } = await response.json();
    assert.equal(vehicle.make, 'Toyota');
    assert.equal(vehicle.plate, 'AB-123-CD');
    assert.equal(vehicle.mileage, 0);
    assert.equal(vehicle.owner, undefined);
    assert.equal(vehicle.photoData, undefined);
    assert.ok(vehicle.createdAt && vehicle.updatedAt);
    assert.equal(String((await Vehicle.findById(vehicle.id)).owner), owner.id);
    path = `${collection}/${vehicle.id}`;
    photoUrl = vehicle.photoUrl;
  });

  await t.test('refus sans session et accès limité au propriétaire', async () => {
    for (const [route, method, body] of [[collection, 'GET'], [collection, 'POST', valid], [path, 'GET'], [path, 'PATCH', { mileage: 40 }], [path, 'DELETE'], [photoUrl, 'GET']]) {
      assert.equal((await send(route, { method, body, csrf: false })).status, 401);
    }
    const otherList = await send(collection, { cookie: other.cookie });
    assert.deepEqual(await otherList.json(), { vehicles: [] });
    for (const [route, method, body] of [[path, 'GET'], [path, 'PATCH', { mileage: 40 }], [path, 'DELETE'], [photoUrl, 'GET']]) {
      assert.equal((await send(route, { method, body, cookie: other.cookie })).status, 404);
    }
    assert.equal((await send(`${collection}/incorrect`, { cookie: owner.cookie })).status, 400);
  });

  await t.test('consultation du garage et de la photo privée', async () => {
    const otherVehicle = await send(collection, { method: 'POST', cookie: other.cookie, body: { make: 'Renault', model: 'Clio', year: 2020, plate: 'XY-987-CD' } });
    assert.equal(otherVehicle.status, 201);
    const { vehicle } = await otherVehicle.json();
    assert.equal(vehicle.photoUrl, null);
    assert.equal(vehicle.mileage, null);
    const list = await send(collection, { cookie: owner.cookie });
    assert.equal(list.status, 200);
    assert.deepEqual((await list.json()).vehicles.map(({ plate }) => plate), ['AB-123-CD']);
    const otherList = await send(collection, { cookie: other.cookie });
    assert.deepEqual((await otherList.json()).vehicles.map(({ plate }) => plate), ['XY-987-CD']);
    assert.equal((await send(path, { cookie: owner.cookie })).status, 200);
    const photo = await send(photoUrl, { cookie: owner.cookie });
    assert.equal(photo.status, 200);
    assert.equal(photo.headers.get('content-type'), 'image/png');
    assert.equal(photo.headers.get('cache-control'), 'no-store');
    assert.deepEqual(Buffer.from(await photo.arrayBuffer()), png);
  });

  await t.test('modification partielle et suppression des données facultatives', async () => {
    assert.equal((await send(path, { method: 'PATCH', cookie: owner.cookie, body: { mileage: 10.5 } })).status, 400);
    assert.equal((await send(path, { method: 'PATCH', cookie: owner.cookie, body: { owner: other.id } })).status, 400);
    assert.equal((await send(path, { method: 'PATCH', cookie: owner.cookie, body: { model: 'Autre' }, requestOrigin: 'https://other.example.test' })).status, 403);
    assert.equal((await send(path, { method: 'DELETE', cookie: owner.cookie, csrf: false })).status, 403);
    const response = await send(path, { method: 'PATCH', cookie: owner.cookie, body: { mileage: null, fuelType: null, photo: null, model: 'Corolla Touring' } });
    assert.equal(response.status, 200);
    const { vehicle } = await response.json();
    assert.equal(vehicle.model, 'Corolla Touring');
    assert.equal(vehicle.mileage, null);
    assert.equal(vehicle.fuelType, null);
    assert.equal(vehicle.photoUrl, null);
    assert.equal(vehicle.make, 'Toyota');
    assert.equal((await send(photoUrl, { cookie: owner.cookie })).status, 404);
  });

  await t.test('persistance après redémarrage de l’API et suppression', async () => {
    await new Promise((resolve) => server.close(resolve));
    await start();
    const response = await send(path, { cookie: owner.cookie });
    assert.equal(response.status, 200);
    assert.equal((await response.json()).vehicle.model, 'Corolla Touring');
    assert.equal((await send(path, { method: 'DELETE', cookie: owner.cookie })).status, 204);
    assert.equal((await send(path, { cookie: owner.cookie })).status, 404);
    const list = await send(collection, { cookie: owner.cookie });
    assert.deepEqual(await list.json(), { vehicles: [] });
  });
});
