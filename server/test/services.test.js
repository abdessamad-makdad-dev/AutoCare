import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { test } from 'node:test';
import mongoose from 'mongoose';
import { createApp } from '../src/app.js';
import { createSessionConfig } from '../src/auth/session.js';
import { Service } from '../src/models/service.js';
import { User } from '../src/models/user.js';
import { seedServices } from '../src/services/seed.js';

test('catalogue des services dans MongoDB', async (t) => {
  const uri = process.env.TEST_MONGODB_URI || process.env.MONGODB_URI;
  assert.ok(uri, 'Configurez TEST_MONGODB_URI ou MONGODB_URI.');
  await mongoose.connect(uri, { dbName: `autocare_service_test_${randomUUID().replaceAll('-', '')}`, serverSelectionTimeoutMS: 5000 });
  const origin = 'http://127.0.0.1:5173';
  let server;
  t.after(async () => {
    try {
      if (server?.listening) await new Promise((resolve) => server.close(resolve));
      await mongoose.connection.dropDatabase();
    } finally {
      await mongoose.disconnect();
    }
  });

  await User.createIndexes();
  const sessions = await createSessionConfig({ connection: mongoose.connection, secret: randomBytes(32).toString('hex'), secure: false });
  server = createApp({ allowedOrigins: new Set([origin]), sessions, secure: false }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  const base = `http://127.0.0.1:${server.address().port}`;
  const registration = await fetch(`${base}/api/auth/register`, {
    method: 'POST',
    headers: { Origin: origin, 'Content-Type': 'application/json', 'X-AutoCare-Request': '1' },
    body: JSON.stringify({ fullName: 'Compte Catalogue', email: 'catalogue@example.test', password: randomBytes(18).toString('hex') }),
  });
  assert.equal(registration.status, 201);
  const cookie = registration.headers.get('set-cookie').split(';')[0];
  const read = (suffix = '') => fetch(`${base}/api/services${suffix}`, { headers: { Cookie: cookie } });

  await t.test('lecture du catalogue vide puis alimenté par MongoDB', async () => {
    const anonymous = await fetch(`${base}/api/services`);
    assert.equal(anonymous.status, 401);
    const empty = await read();
    assert.deepEqual(await empty.json(), { services: [] });

    assert.deepEqual(await seedServices(), { inserted: 3, existing: 0 });
    const response = await read();
    assert.equal(response.status, 200);
    const { services } = await response.json();
    assert.equal(services.length, 3);
    assert.deepEqual(services.map(({ category }) => category).sort(), ['car-wash', 'maintenance', 'oil-change']);
    assert.ok(services.every(({ demoPricing, fromPriceMad }) => demoPricing && fromPriceMad > 0));
    assert.equal((await read('?category=hors-catalogue')).status, 400);
    const filtered = await read('?category=oil-change');
    assert.deepEqual((await filtered.json()).services.map(({ slug }) => slug), ['vidange-moteur']);
  });

  await t.test('fiche par identifiant ou slug, formules en MAD et marques d’huile', async () => {
    const response = await read('/vidange-moteur');
    assert.equal(response.status, 200);
    const { service } = await response.json();
    assert.equal(service.packages.length, 3);
    assert.deepEqual(service.packages.map(({ priceMad }) => priceMad), [260, 340, 450]);
    const formula = service.packages[2];
    assert.equal(formula.durationMinutes, 50);
    assert.ok(formula.inclusions.includes('Remplacement du filtre à huile'));
    assert.equal(formula.oil.type, 'Huile synthétique');
    assert.ok(formula.oil.brands.some(({ name, viscosity }) => name === 'Mobil 1' && viscosity === '5W-30'));
    const byId = await read(`/${service.id}`);
    assert.deepEqual((await byId.json()).service, service);
  });

  await t.test('services inexistants et inactifs exclus de la liste et des détails', async () => {
    const wash = await Service.findOneAndUpdate({ slug: 'lavage-auto' }, { active: false }, { returnDocument: 'after' });
    for (const id of ['inexistant', wash.slug, wash.id]) assert.equal((await read(`/${id}`)).status, 404);
    assert.deepEqual((await (await read('?category=car-wash')).json()).services, []);
    const list = await read();
    assert.ok((await list.json()).services.every(({ id }) => id !== wash.id));
  });

  await t.test('seed réexécutable sans doublons et respect des modifications en base', async () => {
    await Service.updateOne({ slug: 'entretien-auto' }, { $set: { name: 'Entretien de printemps', 'packages.0.priceMad': 199.5 } });
    assert.deepEqual(await seedServices(), { inserted: 0, existing: 3 });
    assert.equal(await Service.countDocuments(), 3);
    assert.equal(await Service.countDocuments({ active: false }), 1);
    const { service } = await (await read('/entretien-auto')).json();
    assert.equal(service.name, 'Entretien de printemps');
    assert.equal(service.fromPriceMad, 199.5);
  });
});
