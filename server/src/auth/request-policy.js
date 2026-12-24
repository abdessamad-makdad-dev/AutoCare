import { User } from '../models/user.js';
import { canSignIn, roleOf } from './identity.js';

export function sessionRequestPolicy({ allowedOrigins, sessions }) {
  return (request, response, next) => {
    response.set('Cache-Control', 'no-store');
    response.set('Cross-Origin-Resource-Policy', 'same-origin');
    if (sessions.cookie.secure && !request.secure) {
      return response.status(403).json({ message: 'Une connexion HTTPS est requise.' });
    }

    const requiresJson = ['POST', 'PATCH', 'PUT'].includes(request.method);
    if (requiresJson || request.method === 'DELETE') {
      const origin = request.get('Origin');
      if (request.get('X-AutoCare-Request') !== '1' || (origin && !allowedOrigins.has(origin))) {
        return response.status(403).json({ message: 'Origine de la requête refusée.' });
      }
      if (requiresJson && !request.is('application/json')) {
        return response.status(415).json({ message: 'Un corps JSON est requis.' });
      }
    }

    next();
  };
}

export async function requireUser(request, response, next) {
  const { userId, expiresAt, credentialVersion = 0, role } = request.session;
  if (userId && expiresAt > Date.now()) {
    const user = await User.findById(userId);
    if (canSignIn(user) && user.credentialVersion === credentialVersion) {
      const currentRole = roleOf(user);
      if (role === currentRole || (role === undefined && currentRole !== 'admin')) {
        request.user = user;
        return next();
      }
    }
  }
  response.set('Cache-Control', 'no-store').status(401).json({ message: 'Connectez-vous pour accéder à votre espace.' });
}

export function requireRole(role) {
  return (request, response, next) => {
    if (roleOf(request.user) !== role) {
      return response.status(403).json({ message: 'Vous n’êtes pas autorisé à accéder à cet espace.' });
    }
    next();
  };
}
