import express, { Router } from 'express';
import { bookingStages, nextBookingStage } from '../../../shared/booking-status.mjs';
import { requireUser, sessionRequestPolicy } from '../auth/request-policy.js';
import { Booking } from '../models/booking.js';
import { ServiceCenter } from '../models/service-center.js';
import { bookingHistory, describeBooking } from './presentation.js';
import { deliverBookingNotifications } from '../notifications/delivery.js';

const notFound = { message: 'Cette réservation est introuvable dans votre centre.' };
const details = { includeHistory: true, includeActors: true };

export function createManagerBookingRouter(config) {
  const router = Router();
  router.use(config.sessions.middleware, requireUser, sessionRequestPolicy(config));
  router.use(async (request, response, next) => {
    const centerId = request.user.managedCenter;
    const center = centerId && await ServiceCenter.findOne({ _id: centerId, active: true }).select('name city');
    if (!center) return response.status(403).json({ message: 'Cet espace est réservé aux gestionnaires d’un centre actif.' });
    request.managerCenter = center;
    next();
  });
  router.use(express.json({ limit: '4kb' }));

  router.param('id', (_request, response, next, id) => {
    if (!/^[0-9a-f]{24}$/i.test(id)) return response.status(400).json({ message: 'L’identifiant de réservation est invalide.' });
    next();
  });

  router.get('/', async (request, response) => {
    const { _id, name, city } = request.managerCenter;
    const bookings = await Booking.find({ center: _id }).sort({ startsAt: -1, _id: -1 });
    response.json({ center: { name, city }, bookings: bookings.map((booking) => describeBooking(booking)) });
  });

  router.get('/:id', async (request, response) => {
    const booking = await Booking.findOne({ _id: request.params.id, center: request.managerCenter._id });
    if (!booking) return response.status(404).json(notFound);
    response.json({ booking: describeBooking(booking, details) });
  });

  router.patch('/:id/status', async (request, response) => {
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
    const updated = await Booking.findOneAndUpdate({ ...scope, status: booking.status }, {
      $set: { status }, $push: { statusHistory: { $each: entries }, notificationOutbox: { status, changedAt: event.changedAt } },
    }, { returnDocument: 'after', runValidators: true });
    if (!updated) return response.status(409).json({ message: 'Une autre mise à jour a été enregistrée. Actualisez la réservation.' });
    await deliverBookingNotifications(updated._id);
    response.json({ booking: describeBooking(updated, details) });
  });

  return router;
}
