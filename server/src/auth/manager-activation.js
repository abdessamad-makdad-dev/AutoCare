import { createHash } from 'node:crypto';
import { User } from '../models/user.js';
import { hashPassword } from './password.js';

const tokenPattern = /^[a-f0-9]{64}$/;
const inviteDuration = 24 * 60 * 60 * 1000;

export function isActivationSecret(value) {
  return typeof value === 'string' && tokenPattern.test(value);
}

export function managerInvitation(activationDigest) {
  return { activationDigest, activationExpiresAt: new Date(Date.now() + inviteDuration) };
}

export async function activateManager(request, response) {
  const { body } = request;
  if (!body || Object.keys(body).length !== 2 || !isActivationSecret(body.token)
    || typeof body.password !== 'string' || body.password.length < 12 || body.password.length > 128) {
    return response.status(400).json({ message: 'Le lien ou le mot de passe saisi est invalide.' });
  }

  const activationDigest = createHash('sha256').update(body.token, 'ascii').digest('hex');
  const scope = { activationDigest, role: 'manager', active: true, activationRequired: true };
  const unavailable = { message: 'Ce lien est indisponible. Demandez un nouveau lien à votre administrateur.' };
  const account = await User.exists({ ...scope, activationExpiresAt: { $gt: new Date() } });
  if (!account) return response.status(400).json(unavailable);

  const passwordHash = await hashPassword(body.password);
  const result = await User.updateOne({ ...scope, _id: account._id, activationExpiresAt: { $gt: new Date() } }, {
    $set: { passwordHash, activationRequired: false },
    $unset: { activationDigest: 1, activationExpiresAt: 1 },
    $inc: { credentialVersion: 1 },
  }, { runValidators: true });
  if (!result.matchedCount) return response.status(400).json(unavailable);
  response.sendStatus(204);
}
