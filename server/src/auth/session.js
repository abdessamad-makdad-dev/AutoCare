import MongoStore from 'connect-mongo';
import session from 'express-session';
import { roleOf } from './identity.js';

const sessionDuration = 8 * 60 * 60 * 1000;

export async function createSessionConfig({ connection, secret, secure }) {
  await connection.db.collection('sessions').createIndex({ expires: 1 }, { expireAfterSeconds: 0 });
  const store = MongoStore.create({
    client: connection.getClient(),
    dbName: connection.name,
    collectionName: 'sessions',
    autoRemove: 'disabled',
    touchAfter: sessionDuration / 1000,
  });
  const cookieName = secure ? '__Host-autocare.sid' : 'autocare.sid';
  const cookie = { httpOnly: true, sameSite: 'lax', secure, path: '/' };

  return {
    cookie,
    cookieName,
    middleware: session({
      name: cookieName,
      secret,
      store,
      resave: false,
      saveUninitialized: false,
      cookie: { ...cookie, maxAge: sessionDuration },
    }),
  };
}

export async function signIn(request, user) {
  await new Promise((resolve, reject) => request.session.regenerate((error) => error ? reject(error) : resolve()));
  request.session.userId = user.id;
  request.session.credentialVersion = user.credentialVersion;
  request.session.role = roleOf(user);
  request.session.expiresAt = Date.now() + sessionDuration;
  await new Promise((resolve, reject) => request.session.save((error) => error ? reject(error) : resolve()));
}
