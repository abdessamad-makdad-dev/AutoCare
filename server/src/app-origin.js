import { isIP } from 'node:net';

const developmentOrigins = [
  'http://127.0.0.1:5173',
  'http://localhost:5173',
  'http://127.0.0.1:4173',
  'http://localhost:4173',
];

function isPublicHostname(value) {
  const hostname = value.replace(/\.$/u, '').replace(/^\[|\]$/gu, '');
  return !isIP(hostname) && hostname.includes('.') && hostname.length <= 253
    && hostname.split('.').every((label) => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/u.test(label))
    && !/\.(?:localhost|local|test|invalid|example|internal|lan|home\.arpa|onion)$/u.test(hostname);
}

export function configuredOrigins(value, production = false) {
  if (!value && !production) return new Set(developmentOrigins);
  const url = typeof value === 'string' && URL.parse(value);
  if (!url || !['http:', 'https:'].includes(url.protocol) || url.origin !== value
    || (production && (url.protocol !== 'https:' || !isPublicHostname(url.hostname)))) {
    throw new Error(production
      ? 'APP_ORIGIN doit être l’origine HTTPS publique d’AutoCare, avec un nom de domaine et sans chemin.'
      : 'APP_ORIGIN doit être une origine HTTP ou HTTPS sans chemin.');
  }
  return new Set([url.origin]);
}
