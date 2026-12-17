import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { test } from 'node:test';
import mongoose from 'mongoose';
import { createApp } from '../src/app.js';
import { createSessionConfig } from '../src/auth/session.js';
import { seedCenters } from '../src/bookings/seed.js';
import { createDemoManager } from '../src/bookings/seed-manager.js';
import { ServiceCenter } from '../src/models/service-center.js';
import { User } from '../src/models/user.js';

test('gestion du compte et rotation des sessions', async (t) => {
  const uri = process.env.TEST_MONGODB_URI || process.env.MONGODB_URI;
  assert.ok(uri, 'Configurez TEST_MONGODB_URI ou MONGODB_URI.');
  await mongoose.connect(uri, { dbName: `autocare_account_${randomUUID().replaceAll('-', '')}`, serverSelectionTimeoutMS: 5000 });
  const origin = 'http://127.0.0.1:5173';
  let server;
  t.after(async () => {
    try {
      if (server?.listening) await new Promise((resolve) => server.close(resolve));
      await mongoose.connection.dropDatabase();
    } finally { await mongoose.disconnect(); }
  });
  await Promise.all([User.createIndexes(), seedCenters()]);
  const sessions = await createSessionConfig({ connection: mongoose.connection, secret: randomBytes(32).toString('hex'), secure: false });
  server = createApp({ allowedOrigins: new Set([origin]), sessions, secure: false }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  const base = `http://127.0.0.1:${server.address().port}/api`;
  const oldEmail = 'client@example.test';
  const newEmail = 'nouveau@example.test';
  const currentPassword = randomBytes(18).toString('hex');
  const newPassword = randomBytes(18).toString('hex');

  function send(path, { body, cookie, method = body ? 'POST' : 'GET', csrf = true } = {}) {
    const headers = { Origin: origin };
    if (cookie) headers.Cookie = cookie;
    if (body) headers['Content-Type'] = 'application/json';
    if (body && csrf) headers['X-AutoCare-Request'] = '1';
    return fetch(`${base}/${path}`, { method, headers, body: JSON.stringify(body) });
  }

  const cookieFrom = (response) => response.headers.get('set-cookie').split(';')[0];
  const register = (email) => send('auth/register', { body: { fullName: 'Camille Test', email, password: currentPassword } });
  const login = (email, password) => send('auth/login', { body: { email, password } });
  const update = (path, cookie, body, csrf = true) => send(`account/${path}`, { cookie, body, method: 'PATCH', csrf });
  const read = (cookie) => send('account', { cookie });
  const initial = await register(oldEmail);
  assert.equal(initial.status, 201);
  let cookie = cookieFrom(initial);
  const account = (await initial.json()).user;
  await User.collection.updateOne({ _id: new mongoose.Types.ObjectId(account.id) }, { $unset: { credentialVersion: 1 } });
  const sessionDocuments = mongoose.connection.db.collection('sessions');
  const originalSession = await sessionDocuments.findOne({ session: { $regex: account.id } });
  const legacySession = JSON.parse(originalSession.session);
  delete legacySession.credentialVersion;
  await sessionDocuments.updateOne({ _id: originalSession._id }, { $set: { session: JSON.stringify(legacySession) } });
  assert.equal((await register('utilise@example.test')).status, 201);

  await t.test('lecture privée et validation du nom complet', async () => {
    assert.equal((await read()).status, 401);
    const profile = (await (await read(cookie)).json()).profile;
    assert.deepEqual(profile, { ...account, center: null, preferences: { booking: true, tracking: true } });
    const invalid = await update('profile', cookie, { fullName: ' ' });
    assert.equal(invalid.status, 400);
    assert.equal((await update('profile', cookie, { fullName: 'Camille Dupont' }, false)).status, 403);
    const changed = await update('profile', cookie, { fullName: ' Camille Dupont ' });
    assert.equal(changed.status, 200);
    assert.equal((await changed.json()).user.fullName, 'Camille Dupont');
    assert.equal((await (await send('auth/me', { cookie })).json()).user.fullName, 'Camille Dupont');
  });

  await t.test('réauthentification, unicité et normalisation pour changer d’adresse', async () => {
    const concurrent = cookieFrom(await login(oldEmail, currentPassword));
    assert.equal((await update('profile', cookie, { email: newEmail, currentPassword: 'incorrect' })).status, 403);
    assert.equal((await update('profile', cookie, { email: ' UTILISE@example.test ', currentPassword })).status, 409);
    const updated = await update('profile', cookie, { email: ' NOUVEAU@EXAMPLE.TEST ', currentPassword });
    assert.equal(updated.status, 200);
    assert.deepEqual((await updated.json()).user, { id: account.id, email: newEmail, fullName: 'Camille Dupont' });
    assert.equal((await read(cookie)).status, 401);
    assert.equal((await read(concurrent)).status, 401);
    cookie = cookieFrom(updated);
    assert.equal((await read(cookie)).status, 200);
    assert.equal((await login(oldEmail, currentPassword)).status, 401);
  });

  await t.test('mot de passe changé et autres sessions invalidées', async () => {
    const concurrent = cookieFrom(await login(newEmail, currentPassword));
    assert.equal((await update('password', cookie, { currentPassword: 'incorrect', newPassword })).status, 403);
    const updated = await update('password', cookie, { currentPassword, newPassword });
    assert.equal(updated.status, 200);
    assert.equal((await read(cookie)).status, 401);
    assert.equal((await read(concurrent)).status, 401);
    cookie = cookieFrom(updated);
    assert.equal((await read(cookie)).status, 200);
    assert.equal((await login(newEmail, currentPassword)).status, 401);
    assert.equal((await login(newEmail, newPassword)).status, 200);
    const stored = await User.findById(account.id).select('+passwordHash');
    assert.match(stored.passwordHash, /^scrypt-v1:/);
    assert.notEqual(stored.passwordHash, newPassword);
    assert.equal(stored.credentialVersion, 2);
  });

  await t.test('rôles et affectations restent en lecture seule', async () => {
    const { email, password, id } = await createDemoManager('casablanca-centre-demo', 'manager@example.test');
    const manager = cookieFrom(await login(email, password));
    const center = await ServiceCenter.findOne({ slug: 'casablanca-centre-demo' });
    assert.equal((await update('profile', cookie, { fullName: 'Client', role: 'manager', managedCenter: center.id })).status, 400);
    assert.equal((await update('profile', manager, { fullName: 'Responsable', managedCenter: null })).status, 400);
    assert.equal((await update('profile', manager, { fullName: 'Responsable Du Centre' })).status, 200);
    const profile = (await (await read(manager)).json()).profile;
    assert.deepEqual(profile.center, { name: center.name, city: center.city, active: true });
    assert.equal(profile.role, 'manager');
    assert.equal(String((await User.findById(id)).managedCenter), center.id);
  });

  await t.test('préférences strictes conservées après reconnexion', async () => {
    assert.equal((await update('preferences', cookie, { tracking: 'false' })).status, 400);
    assert.deepEqual(await (await update('preferences', cookie, { booking: false, tracking: false })).json(), { preferences: { booking: false, tracking: false } });
    const nextLogin = cookieFrom(await login(newEmail, newPassword));
    assert.deepEqual((await (await read(nextLogin)).json()).profile.preferences, { booking: false, tracking: false });
  });
});
