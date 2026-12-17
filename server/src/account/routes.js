import express, { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { isEmail, normalizeEmail, publicUser } from '../auth/identity.js';
import { hashPassword, verifyPassword } from '../auth/password.js';
import { requireUser, sessionRequestPolicy } from '../auth/request-policy.js';
import { signIn } from '../auth/session.js';
import { ServiceCenter } from '../models/service-center.js';
import { User } from '../models/user.js';

const invalid = { message: 'Les informations transmises sont invalides.' };
const denied = { message: 'Le mot de passe actuel est incorrect.', fields: { currentPassword: 'Vérifiez votre mot de passe actuel.' } };
const changed = { message: 'Les informations du compte ont changé. Reconnectez-vous avant de réessayer.' };

function validFields(body, fields) {
  return body && typeof body === 'object' && !Array.isArray(body) && Object.keys(body).length > 0
    && Object.keys(body).every((name) => fields.includes(name));
}

function passwordInput(value) {
  return typeof value === 'string' && value.length > 0 && value.length <= 128;
}

function credentialsScope(user) {
  // Older user documents and sessions both start at version zero.
  return { _id: user._id, credentialVersion: user.credentialVersion === 0 ? { $in: [0, null] } : user.credentialVersion };
}

function preferences(user) {
  return { booking: user.notificationPreferences.booking, ...(user.managedCenter ? {} : { tracking: user.notificationPreferences.tracking }) };
}

async function checkPassword(user, password) {
  if (!passwordInput(password)) return false;
  const current = await User.findOne(credentialsScope(user)).select('+passwordHash');
  return current && await verifyPassword(password, current.passwordHash);
}

export function createAccountRouter(config) {
  const router = Router();
  const writeLimit = rateLimit({
    windowMs: 15 * 60 * 1000, limit: 8, keyGenerator: (request) => request.user.id,
    standardHeaders: 'draft-8', legacyHeaders: false, skipSuccessfulRequests: true,
    message: { message: 'Trop de demandes. Réessayez dans 15 minutes.' },
  });
  router.use(config.sessions.middleware, requireUser, sessionRequestPolicy(config), express.json({ limit: '8kb' }));

  router.get('/', async (request, response) => {
    const user = request.user;
    const center = user.managedCenter ? await ServiceCenter.findById(user.managedCenter).select('name city active') : null;
    response.json({ profile: { ...publicUser(user), center: center ? { name: center.name, city: center.city, active: center.active } : null, preferences: preferences(user) } });
  });

  router.patch('/profile', writeLimit, async (request, response) => {
    const { body, user } = request;
    if (!validFields(body, ['fullName', 'email', 'currentPassword']) || (!Object.hasOwn(body, 'fullName') && !Object.hasOwn(body, 'email'))) {
      return response.status(400).json(invalid);
    }
    const fullName = typeof body.fullName === 'string' ? body.fullName.trim() : '';
    const email = normalizeEmail(body.email);
    const fields = {};
    const changes = {};
    if (Object.hasOwn(body, 'fullName')) {
      if (fullName.length < 2 || fullName.length > 100 || /[\u0000-\u001f\u007f]/u.test(fullName)) fields.fullName = 'Saisissez un nom complet de 2 à 100 caractères.';
      else changes.fullName = fullName;
    }
    if (Object.hasOwn(body, 'email')) {
      if (!isEmail(email)) fields.email = 'Saisissez une adresse e-mail valide.';
      else if (email !== user.email) changes.email = email;
    }
    if (Object.keys(fields).length) return response.status(400).json({ ...invalid, fields });
    if (changes.email && !await checkPassword(user, body.currentPassword)) return response.status(403).json(denied);
    if (changes.email === undefined && changes.fullName === undefined) return response.json({ user: publicUser(user), expiresAt: request.session.expiresAt });

    let updated;
    try {
      updated = await User.findOneAndUpdate(credentialsScope(user), {
        $set: changes, ...(changes.email && { $inc: { credentialVersion: 1 } }),
      }, { returnDocument: 'after', runValidators: true });
    } catch (error) {
      if (error.code !== 11000) throw error;
      return response.status(409).json({ message: 'Cette adresse e-mail est déjà utilisée.', fields: { email: 'Choisissez une autre adresse e-mail.' } });
    }
    if (!updated) return response.status(409).json(changed);
    if (changes.email) await signIn(request, updated.id, updated.credentialVersion);
    response.json({ user: publicUser(updated), expiresAt: request.session.expiresAt });
  });

  router.patch('/password', writeLimit, async (request, response) => {
    const { body, user } = request;
    if (!validFields(body, ['currentPassword', 'newPassword'])) return response.status(400).json(invalid);
    if (!passwordInput(body.newPassword) || body.newPassword.length < 12 || body.newPassword === body.currentPassword) {
      return response.status(400).json({ ...invalid, fields: { newPassword: 'Choisissez un mot de passe différent de l’actuel, de 12 à 128 caractères.' } });
    }
    if (!await checkPassword(user, body.currentPassword)) return response.status(403).json(denied);
    const passwordHash = await hashPassword(body.newPassword);
    const updated = await User.findOneAndUpdate(credentialsScope(user), {
      $set: { passwordHash }, $inc: { credentialVersion: 1 },
    }, { returnDocument: 'after' });
    if (!updated) return response.status(409).json(changed);
    await signIn(request, updated.id, updated.credentialVersion);
    response.json({ user: publicUser(updated), expiresAt: request.session.expiresAt });
  });

  router.patch('/preferences', writeLimit, async (request, response) => {
    const { body, user } = request;
    const keys = user.managedCenter ? ['booking'] : ['booking', 'tracking'];
    if (!validFields(body, keys) || Object.values(body).some((value) => typeof value !== 'boolean')) return response.status(400).json(invalid);
    const changes = Object.fromEntries(Object.entries(body).map(([key, value]) => [`notificationPreferences.${key}`, value]));
    const updated = await User.findOneAndUpdate(credentialsScope(user), { $set: changes }, { returnDocument: 'after', runValidators: true });
    if (!updated) return response.status(409).json(changed);
    response.json({ preferences: preferences(updated) });
  });

  return router;
}
