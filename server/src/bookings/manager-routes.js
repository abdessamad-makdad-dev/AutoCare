import express, { Router } from 'express';
import { bookingStages, nextBookingStage } from '../../../shared/booking-status.mjs';
import { credentialsScope, managerAccounts } from '../auth/identity.js';
import { requireRole, requireUser, sessionRequestPolicy } from '../auth/request-policy.js';
import { Booking } from '../models/booking.js';
import { ServiceCenter } from '../models/service-center.js';
import { User } from '../models/user.js';
import { bookingHistory, describeBooking } from './presentation.js';
import { deliverBookingNotifications } from '../notifications/delivery.js';

const notFound = { message: 'Cette réservation est introuvable dans votre centre.' };
const details = { includeHistory: true, includeActors: true };

export function createManagerBookingRouter(config) {
  const router = Router();
  router.use(config.sessions.middleware, requireUser, requireRole('manager'), sessionRequestPolicy(config));
  router.use(async (request, response, next) => {
    const centerId = request.user.managedCenter;
    const center = centerId && await ServiceCenter.findById(centerId).select('name city active');
    if (!center) return response.status(403).json({ message: 'Aucun centre n’est affecté à votre compte.' });
    request.managerCenter = center;
    next();
  });
  router.use(express.json({ limit: '4kb' }));

  router.param('id', (_request, response, next, id) => {
    if (!/^[0-9a-f]{24}$/i.test(id)) return response.status(400).json({ message: 'L’identifiant de réservation est invalide.' });
    next();
  });

  router.get('/', async (request, response) => {
    const { _id, name, city, active } = request.managerCenter;
    const bookings = await Booking.find({ center: _id }).sort({ startsAt: -1, _id: -1 });
    response.json({ center: { name, city }, ...(active === false && { readOnly: true }), bookings: bookings.map((booking) => describeBooking(booking)) });
  });

  router.get('/:id', async (request, response) => {
    const booking = await Booking.findOne({ _id: request.params.id, center: request.managerCenter._id });
    if (!booking) return response.status(404).json(notFound);
    response.json({ booking: describeBooking(booking, details), ...(request.managerCenter.active === false && { readOnly: true }) });
  });

  router.patch('/:id/status', async (request, response) => {
    if (!request.managerCenter.active) {
      return response.status(403).json({ message: 'Ce centre est désactivé. Les réservations sont en lecture seule.' });
    }
    const body = request.body;
    const status = body?.status;
    if (!body || Object.keys(body).length !== 1 || !bookingStages.some((stage) => stage.status === status)) {
      return response.status(400).json({ message: 'Le statut demandé est invalide.' });
    }

    const scope = { _id: request.params.id, center: request.managerCenter._id };
    const booking = await Booking.findOne(scope);
    if (!booking) return response.status(404).json(notFound);
    if (nextBookingStage(booking.status)?.status !== status) {
      return response.status(409).json({ message: 'Cette transition n’est plus possible. Consultez l’étape actuelle.' });
    }

    const event = { status, changedAt: new Date(), actor: request.user._id, actorName: request.user.fullName, actorRole: 'manager' };
    const entries = booking.statusHistory.length ? [event] : [...bookingHistory(booking), event];
    const [authorized, openCenter] = await Promise.all([
      User.exists({ ...credentialsScope(request.user), ...managerAccounts, managedCenter: request.managerCenter._id,
        active: { $ne: false }, activationRequired: { $ne: true } }),
      ServiceCenter.exists({ _id: request.managerCenter._id, active: true }),
    ]);
    if (!authorized) return response.status(401).json({ message: 'Votre session a changé. Reconnectez-vous.' });
    if (!openCenter) return response.status(403).json({ message: 'Ce centre est désactivé. Les réservations sont en lecture seule.' });
    const updated = await Booking.findOneAndUpdate({ ...scope, status: booking.status }, {
      $set: { status }, $push: { statusHistory: { $each: entries }, notificationOutbox: { status, changedAt: event.changedAt } },
    }, { returnDocument: 'after', runValidators: true });
    if (!updated) return response.status(409).json({ message: 'Une autre mise à jour a été enregistrée. Actualisez la réservation.' });
    await deliverBookingNotifications(updated._id);
    response.json({ booking: describeBooking(updated, details) });
  });

  return router;
}
