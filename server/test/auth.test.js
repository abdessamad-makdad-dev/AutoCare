import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { test } from 'node:test';
import mongoose from 'mongoose';
import { createApp } from '../src/app.js';
import { createSessionConfig } from '../src/auth/session.js';
import { User } from '../src/models/user.js';

test('authentification avec MongoDB', async (t) => {
  const uri = process.env.TEST_MONGODB_URI || process.env.MONGODB_URI;
  assert.ok(uri, 'Configurez TEST_MONGODB_URI ou MONGODB_URI pour les tests d’intégration.');
  const dbName = `autocare_test_${randomUUID().replaceAll('-', '')}`;
  await mongoose.connect(uri, { dbName, serverSelectionTimeoutMS: 5000 });

  const secret = randomBytes(32).toString('hex');
  const webOrigin = 'http://127.0.0.1:5173';
  const productionOrigin = 'https://autocare.example.org';
  const email = 'integration@example.test';
  const password = randomBytes(18).toString('hex');
  let listener;
  let base;
  let cookie;
  t.after(async () => {
    try {
      if (listener?.listening) await new Promise((resolve) => listener.close(resolve));
      await mongoose.connection.dropDatabase();
    } finally {
      await mongoose.disconnect();
    }
  });
  await User.createIndexes();

  async function startApi(secure = false) {
    const sessions = await createSessionConfig({ connection: mongoose.connection, secret, secure });
    const app = createApp({ allowedOrigins: new Set([secure ? productionOrigin : webOrigin]), sessions, secure });
    listener = app.listen(0, '127.0.0.1');
    await once(listener, 'listening');
    base = `http://127.0.0.1:${listener.address().port}/api/auth`;
  }

  function send(route, { body, session, includeHeader = true, https = false, origin = https ? productionOrigin : webOrigin } = {}) {
    const headers = { Origin: origin };
    if (session) headers.Cookie = session;
    if (https) headers['X-Forwarded-Proto'] = 'https';
    if (body) {
      headers['Content-Type'] = 'application/json';
      if (includeHeader) headers['X-AutoCare-Request'] = '1';
    }
    return fetch(`${base}/${route}`, { method: body ? 'POST' : 'GET', headers, body: JSON.stringify(body) });
  }

  await startApi();

  await t.test('route privée sans session et protections d’origine', async () => {
    const signedOut = await send('me');
    assert.equal(signedOut.status, 401);
    assert.equal(signedOut.headers.get('x-frame-options'), 'DENY');
    assert.equal(signedOut.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(signedOut.headers.get('cross-origin-resource-policy'), 'same-origin');
    assert.equal((await send('login', { body: {}, includeHeader: false })).status, 403);
    const response = await send('login', { body: {}, origin: 'https://other.example.test' });
    assert.equal(response.status, 403);
    assert.equal(response.headers.get('access-control-allow-origin'), null);
  });

  await t.test('inscription, normalisation et stockage du mot de passe haché', async () => {
    const invalid = await send('register', { body: { fullName: 'A', email: 'invalide', password: 'court' } });
    assert.equal(invalid.status, 400);
    assert.deepEqual(Object.keys((await invalid.json()).fields).sort(), ['email', 'fullName', 'password']);

    const response = await send('register', { body: { fullName: ' Camille Martin ', email: ` ${email.toUpperCase()} `, password } });
    assert.equal(response.status, 201);
    const { user, expiresAt } = await response.json();
    assert.deepEqual(user, { id: user.id, fullName: 'Camille Martin', email });
    assert.ok(expiresAt > Date.now());
    const storedUser = await User.findOne({ email }).select('+passwordHash');
    assert.match(storedUser.passwordHash, /^scrypt-v1:[a-f0-9]{32}:[a-f0-9]{128}$/);
    assert.ok(storedUser.createdAt && storedUser.updatedAt);
    const setCookie = response.headers.get('set-cookie');
    assert.match(setCookie, /HttpOnly/i);
    assert.match(setCookie, /SameSite=Lax/i);
    cookie = setCookie.split(';')[0];
  });

  await t.test('refus des doublons et des identifiants incorrects', async () => {
    assert.equal((await send('register', { body: { fullName: 'Autre personne', email, password } })).status, 409);
    const response = await send('login', { body: { email, password: 'mot-de-passe-incorrect' } });
    const unknown = await send('login', { body: { email: 'absent@example.test', password } });
    assert.equal(response.status, 401);
    assert.equal(unknown.status, 401);
    assert.deepEqual(await response.json(), await unknown.json());
  });

  await t.test('connexion, rotation et persistance de session après redémarrage de l’API', async () => {
    const previous = cookie;
    const response = await send('login', { session: previous, body: { email, password } });
    assert.equal(response.status, 200);
    cookie = response.headers.get('set-cookie').split(';')[0];
    assert.notEqual(cookie, previous);
    assert.equal((await send('me', { session: previous })).status, 401);
    await new Promise((resolve) => listener.close(resolve));
    await startApi();
    const current = await send('me', { session: cookie });
    assert.equal(current.status, 200);
    assert.equal((await current.json()).user.email, email);
  });

  await t.test('déconnexion et invalidation côté serveur', async () => {
    const response = await send('logout', { session: cookie, body: {} });
    assert.equal(response.status, 204);
    assert.match(response.headers.get('set-cookie'), /autocare\.sid=;/);
    assert.equal((await send('me', { session: cookie })).status, 401);
  });

  await t.test('limitation des tentatives de connexion', async () => {
    for (let index = 0; index < 8; index += 1) {
      assert.equal((await send('login', { body: {} })).status, 400);
    }
    const response = await send('login', { body: { email, password } });
    assert.equal(response.status, 429);
    assert.ok(response.headers.has('retry-after'));
  });

  await t.test('HTTPS et attributs du cookie de production', async () => {
    await new Promise((resolve) => listener.close(resolve));
    await startApi(true);
    assert.equal((await send('login', { body: { email, password } })).status, 403);
    const response = await send('login', { body: { email, password }, https: true });
    assert.equal(response.status, 200);
    const secureCookie = response.headers.get('set-cookie');
    assert.match(secureCookie, /^__Host-autocare\.sid=/);
    assert.match(secureCookie, /; Secure(?:;|$)/);
    assert.match(secureCookie, /; Path=\//);
    assert.doesNotMatch(secureCookie, /; Domain=/i);
  });
});
