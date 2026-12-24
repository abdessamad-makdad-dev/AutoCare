import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { User } from '../models/user.js';
import { hashPassword, verifyPassword } from './password.js';
import { signIn } from './session.js';
import { requireUser, sessionRequestPolicy } from './request-policy.js';
import { canSignIn, isEmail, normalizeEmail, publicUser } from './identity.js';
import { activateManager } from './manager-activation.js';

const credentialsError = 'Adresse e-mail ou mot de passe incorrect.';

function validate(body, registering) {
  const fullName = typeof body?.fullName === 'string' ? body.fullName.trim() : '';
  const email = normalizeEmail(body?.email);
  const password = typeof body?.password === 'string' ? body.password : '';
  const fields = {};

  if (registering && (fullName.length < 2 || fullName.length > 100)) {
    fields.fullName = 'Le nom complet doit contenir entre 2 et 100 caractères.';
  }
  if (!isEmail(email)) {
    fields.email = 'Saisissez une adresse e-mail valide.';
  }
  if (registering && (password.length < 12 || password.length > 128)) {
    fields.password = 'Le mot de passe doit contenir entre 12 et 128 caractères.';
  } else if (!registering && (!password || password.length > 128)) {
    fields.password = 'Saisissez votre mot de passe (128 caractères maximum).';
  }

  return { fullName, email, password, fields };
}

function limitAttempts(limit, message) {
  return rateLimit({
    windowMs: 15 * 60 * 1000,
    limit,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    message: { message },
  });
}

export function createAuthRouter({ allowedOrigins, sessions }) {
  const router = Router();
  const loginLimit = limitAttempts(8, 'Trop de tentatives de connexion. Réessayez dans 15 minutes.');
  const registerLimit = limitAttempts(8, 'Trop de tentatives d’inscription. Réessayez dans 15 minutes.');
  const activationLimit = limitAttempts(12, 'Trop de tentatives d’activation. Réessayez dans 15 minutes.');

  router.use(sessionRequestPolicy({ allowedOrigins, sessions }));

  router.post('/register', registerLimit, sessions.middleware, async (request, response) => {
    const { fullName, email, password, fields } = validate(request.body, true);
    if (Object.keys(fields).length) {
      return response.status(400).json({ message: 'Vérifiez les champs du formulaire.', fields });
    }

    let user;
    try {
      user = await User.create({ fullName, email, role: 'client', passwordHash: await hashPassword(password) });
    } catch (error) {
      if (error.code !== 11000) throw error;
      return response.status(409).json({
        message: 'Cette adresse e-mail est déjà utilisée.',
        fields: { email: 'Cette adresse e-mail est déjà utilisée.' },
      });
    }

    await signIn(request, user);
    response.status(201).json({ user: publicUser(user), expiresAt: request.session.expiresAt });
  });

  router.post('/login', loginLimit, sessions.middleware, async (request, response) => {
    const { email, password, fields } = validate(request.body, false);
    if (Object.keys(fields).length) {
      return response.status(400).json({ message: 'Vérifiez les champs du formulaire.', fields });
    }

    const user = await User.findOne({ email }).select('+passwordHash');
    if (!(await verifyPassword(password, user?.passwordHash)) || !canSignIn(user)) {
      return response.status(401).json({ message: credentialsError });
    }

    await signIn(request, user);
    response.json({ user: publicUser(user), expiresAt: request.session.expiresAt });
  });

  router.post('/activate-manager', activationLimit, activateManager);

  router.get('/me', sessions.middleware, requireUser, (request, response) => {
    response.json({ user: publicUser(request.user), expiresAt: request.session.expiresAt });
  });

  router.post('/logout', sessions.middleware, async (request, response) => {
    await new Promise((resolve, reject) => request.session.destroy((error) => error ? reject(error) : resolve()));
    response.clearCookie(sessions.cookieName, sessions.cookie).sendStatus(204);
  });

  return router;
}
