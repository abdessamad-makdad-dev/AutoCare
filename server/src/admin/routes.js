import express, { Router } from 'express';
import { credentialsScope, isEmail, managerAccounts, normalizeEmail } from '../auth/identity.js';
import { isActivationSecret, managerInvitation } from '../auth/manager-activation.js';
import { requireRole, requireUser, sessionRequestPolicy } from '../auth/request-policy.js';
import { Booking } from '../models/booking.js';
import { ServiceCenter } from '../models/service-center.js';
import { User } from '../models/user.js';
import { centerFields, cleanText, isId, readCenter, validFields } from './validation.js';

const invalid = { message: 'Vérifiez les informations du formulaire.' };
const noCenter = { message: 'Centre introuvable.' };
const noManager = { message: 'Gestionnaire introuvable.' };
const inactiveCenter = { message: 'Sélectionnez un centre actif.' };
const staleManager = { message: 'Le compte a changé. Actualisez la liste avant de réessayer.' };
const invitationConflict = { message: 'Le lien n’a pas pu être enregistré. Réessayez pour générer un nouveau lien.' };

function describeCenter(center) {
  const { id, slug, name, city, address, active, demo, categories, capacity, availability } = center;
  return { id, slug, name, city, address, active, demo, categories, capacity, availability };
}

function describeManager(user) {
  return {
    id: user.id, fullName: user.fullName, email: user.email, active: user.active,
    centerId: user.managedCenter?.toString() ?? null, activationRequired: user.activationRequired,
    activationExpiresAt: user.activationExpiresAt ?? null,
  };
}

function checkCenterBody(request, response, next) {
  const creating = request.method === 'POST';
  const allowed = creating ? [...centerFields, 'slug'] : centerFields;
  const required = creating ? allowed.filter((key) => key !== 'active') : [];
  if (!validFields(request.body, allowed, required)) return response.status(400).json(invalid);
  const { fields, values } = readCenter(request.body);
  if (Object.keys(fields).length) return response.status(400).json({ ...invalid, fields });
  request.centerFields = values;
  next();
}

export function createAdminRouter(config) {
  const router = Router();
  router.use(sessionRequestPolicy(config), config.sessions.middleware, requireUser, requireRole('admin'), express.json({ limit: '8kb' }));
  router.param('id', (_request, response, next, id) => {
    if (!isId(id)) return response.status(400).json({ message: 'L’identifiant est invalide.' });
    next();
  });

  router.get('/dashboard', async (_request, response) => {
    const [centers, activeCenters, managers, pendingManagers] = await Promise.all([
      ServiceCenter.countDocuments(), ServiceCenter.countDocuments({ active: true }),
      User.countDocuments(managerAccounts), User.countDocuments({ ...managerAccounts, activationRequired: true }),
    ]);
    response.json({ centers, activeCenters, managers, pendingManagers });
  });

  router.get('/centers', async (_request, response) => {
    const [centers, managers] = await Promise.all([
      ServiceCenter.find().sort({ name: 1, _id: 1 }),
      User.find(managerAccounts).select('fullName managedCenter active activationRequired').sort({ fullName: 1, _id: 1 }),
    ]);
    const byCenter = new Map();
    for (const manager of managers) {
      const key = manager.managedCenter?.toString();
      if (!byCenter.has(key)) byCenter.set(key, []);
      byCenter.get(key).push({
        id: manager.id, fullName: manager.fullName, active: manager.active, activationRequired: manager.activationRequired,
      });
    }
    response.json({ centers: centers.map((center) => ({ ...describeCenter(center), managers: byCenter.get(center.id) ?? [] })) });
  });

  router.post('/centers', checkCenterBody, async (request, response) => {
    try {
      const center = await ServiceCenter.create(request.centerFields);
      response.status(201).json({ center: describeCenter(center) });
    } catch (error) {
      if (error.code !== 11000) throw error;
      response.status(409).json({ message: 'Cet identifiant de centre existe déjà.', fields: { slug: 'Choisissez un identifiant unique.' } });
    }
  });

  router.patch('/centers/:id', checkCenterBody, async (request, response) => {
    const { capacity } = request.centerFields;
    if (capacity !== undefined && await Booking.exists({
      center: request.params.id, lane: { $gt: capacity }, endsAt: { $gt: new Date() },
    })) {
      const message = 'Des réservations en cours ou à venir utilisent encore un poste au-delà de cette capacité.';
      return response.status(409).json({ message, fields: { capacity: message } });
    }
    const center = await ServiceCenter.findByIdAndUpdate(request.params.id, { $set: request.centerFields }, {
      returnDocument: 'after', runValidators: true,
    });
    if (!center) return response.status(404).json(noCenter);
    response.json({ center: describeCenter(center) });
  });

  router.get('/managers', async (_request, response) => {
    const [managers, centers] = await Promise.all([
      User.find(managerAccounts).select('fullName email managedCenter active activationRequired activationExpiresAt').sort({ fullName: 1, _id: 1 }),
      ServiceCenter.find().select('name city active').sort({ name: 1, _id: 1 }),
    ]);
    response.json({
      managers: managers.map(describeManager),
      centers: centers.map(({ id, name, city, active }) => ({ id, name, city, active })),
    });
  });

  router.post('/managers', async (request, response) => {
    const keys = ['fullName', 'email', 'centerId', 'activationDigest'];
    const { body } = request;
    if (!validFields(body, keys, keys) || !isActivationSecret(body.activationDigest)) return response.status(400).json(invalid);
    const fullName = cleanText(body.fullName, 2, 100);
    const email = normalizeEmail(body.email);
    const fields = {};
    if (!fullName) fields.fullName = 'Saisissez un nom de 2 à 100 caractères.';
    if (!isEmail(email)) fields.email = 'Saisissez une adresse e-mail valide.';
    if (!isId(body.centerId)) fields.centerId = 'Sélectionnez un centre.';
    if (Object.keys(fields).length) return response.status(400).json({ ...invalid, fields });

    if (!await ServiceCenter.exists({ _id: body.centerId, active: true })) return response.status(409).json(inactiveCenter);
    try {
      const user = await User.create({
        fullName, email, role: 'manager', managedCenter: body.centerId,
        activationRequired: true, ...managerInvitation(body.activationDigest),
      });
      response.status(201).json({ manager: describeManager(user) });
    } catch (error) {
      if (error.code !== 11000) throw error;
      if (!error.keyPattern?.email) return response.status(409).json(invitationConflict);
      response.status(409).json({ message: 'Cette adresse e-mail est déjà utilisée.', fields: { email: 'Choisissez une autre adresse.' } });
    }
  });

  router.patch('/managers/:id', async (request, response) => {
    const { body } = request;
    if (!validFields(body, ['active', 'centerId'])
      || (Object.hasOwn(body, 'active') && typeof body.active !== 'boolean')
      || (Object.hasOwn(body, 'centerId') && !isId(body.centerId))) return response.status(400).json(invalid);

    const manager = await User.findOne({ ...managerAccounts, _id: request.params.id });
    if (!manager) return response.status(404).json(noManager);
    const changes = {};
    if (body.active !== undefined && body.active !== manager.active) changes.active = body.active;
    if (body.centerId && body.centerId.toLowerCase() !== manager.managedCenter?.toString()) {
      if (!await ServiceCenter.exists({ _id: body.centerId, active: true })) return response.status(409).json(inactiveCenter);
      changes.managedCenter = body.centerId;
    }
    if (!Object.keys(changes).length) return response.json({ manager: describeManager(manager) });

    // Revoke a pending link when its account is disabled or its assignment changes.
    const revoke = changes.active === false || Object.hasOwn(changes, 'managedCenter');
    const updated = await User.findOneAndUpdate({ ...managerAccounts, ...credentialsScope(manager) }, {
      $set: changes, $inc: { credentialVersion: 1 },
      ...(revoke && { $unset: { activationDigest: 1, activationExpiresAt: 1 } }),
    }, { returnDocument: 'after', runValidators: true });
    if (!updated) return response.status(409).json(staleManager);
    response.json({ manager: describeManager(updated) });
  });

  router.post('/managers/:id/activation', async (request, response) => {
    if (!validFields(request.body, ['activationDigest']) || !isActivationSecret(request.body.activationDigest)) {
      return response.status(400).json(invalid);
    }
    const manager = await User.findOne({ ...managerAccounts, _id: request.params.id });
    if (!manager) return response.status(404).json(noManager);
    if (!manager.active || !manager.activationRequired) {
      return response.status(409).json({ message: 'Ce compte ne peut pas recevoir de lien d’activation.' });
    }
    try {
      const updated = await User.findOneAndUpdate({
        ...credentialsScope(manager), role: 'manager', active: true, activationRequired: true,
        activationDigest: { $ne: request.body.activationDigest },
      }, { $set: managerInvitation(request.body.activationDigest), $inc: { credentialVersion: 1 } }, {
        returnDocument: 'after', runValidators: true,
      });
      if (!updated) return response.status(409).json(staleManager);
      response.json({ manager: describeManager(updated) });
    } catch (error) {
      if (error.code !== 11000) throw error;
      response.status(409).json(invitationConflict);
    }
  });

  return router;
}
