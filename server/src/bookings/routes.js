import express, { Router } from 'express';
import { vehicleDisplayName } from '../../../shared/vehicles.mjs';
import { requireRole, requireUser, sessionRequestPolicy } from '../auth/request-policy.js';
import { Booking } from '../models/booking.js';
import { Service } from '../models/service.js';
import { ServiceCenter } from '../models/service-center.js';
import { Vehicle } from '../models/vehicle.js';
import { bookingDate, bookingDateRange, bookingTimeZone, freeLanes, isBookableDate, offeredSlots, parseBookingStart } from './availability.js';
import { confirmationEvent, describeBooking } from './presentation.js';
import { deliverBookingNotifications } from '../notifications/delivery.js';

const idPattern = /^[0-9a-f]{24}$/i;
const requestIdPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const bookingFields = new Set(['vehicleId', 'serviceId', 'packageId', 'centerId', 'startsAt', 'requestId', 'expectedPriceMad']);
const missingFormula = { message: 'Cette formule n’est plus disponible.' };
const missingCenter = { message: 'Ce centre ne propose pas cette prestation.' };
const changedCenter = { message: 'Les paramètres du centre ont changé. Consultez de nouveau ses créneaux.', code: 'slot_unavailable' };
const unavailable = { message: 'Ce créneau n’est plus disponible. Choisissez un autre horaire.', code: 'slot_unavailable' };

function isId(value) {
  return typeof value === 'string' && idPattern.test(value);
}

function describeCenter({ id, name, city, address, demo }) {
  return { id, name, city, address, demo };
}

async function findOffer(serviceId, packageId) {
  const service = await Service.findOne({ _id: serviceId, active: true });
  const formula = service?.packages.id(packageId);
  return formula ? { service, formula } : null;
}

function matchingCenter(service, centerId) {
  return { ...(centerId && { _id: centerId }), active: true, categories: service.category };
}

export function createCenterRouter(config) {
  const router = Router();
  router.use(config.sessions.middleware, requireUser, sessionRequestPolicy(config));

  router.get('/', async (request, response) => {
    const { serviceId, packageId } = request.query;
    if (![serviceId, packageId].every(isId)) return response.status(400).json({ message: 'Choisissez un service et une formule valides.' });
    const offer = await findOffer(serviceId, packageId);
    if (!offer) return response.status(404).json(missingFormula);

    const centers = await ServiceCenter.find(matchingCenter(offer.service)).sort({ city: 1, name: 1 });
    response.json({ centers: centers.map(describeCenter), timeZone: bookingTimeZone, dateRange: bookingDateRange() });
  });

  router.get('/:id/availability', async (request, response) => {
    const { serviceId, packageId, date } = request.query;
    const { id } = request.params;
    if (![serviceId, packageId, id].every(isId)) {
      return response.status(400).json({ message: 'Choisissez un centre, un service et une formule valides.' });
    }
    if (!isBookableDate(date)) {
      return response.status(400).json({ message: 'Choisissez une date valide dans les 30 prochains jours.' });
    }
    const offer = await findOffer(serviceId, packageId);
    if (!offer) return response.status(404).json(missingFormula);
    const center = await ServiceCenter.findOne(matchingCenter(offer.service, id));
    if (!center) return response.status(404).json(missingCenter);

    const { durationMinutes, priceMad } = offer.formula;
    const candidates = offeredSlots(center, date, durationMinutes);
    const booked = candidates.length ? await Booking.find({
      center: center._id, startsAt: { $lt: candidates.at(-1).endsAt }, endsAt: { $gt: candidates[0].startsAt },
    }).select('lane startsAt endsAt').lean() : [];
    const slots = candidates.filter((slot) => freeLanes(center, slot, booked).length).map(({ startsAt, endsAt }) => ({ startsAt, endsAt }));
    response.json({ slots, timeZone: bookingTimeZone, priceMad, durationMinutes, demoPricing: offer.service.demoPricing });
  });

  return router;
}

function sendReplay(response, booking, body, timestamp) {
  const matching = ['vehicle', 'service', 'center'].every((field) => String(booking[field]) === body[`${field}Id`].toLowerCase())
    && String(booking.packageId) === body.packageId.toLowerCase() && booking.startsAt.getTime() === timestamp;
  if (!matching) return response.status(409).json({ message: 'Cette référence de demande a déjà été utilisée.' });
  return response.json({ booking: describeBooking(booking) });
}

export function createBookingRouter(config) {
  const router = Router();
  router.use(config.sessions.middleware, requireUser, sessionRequestPolicy(config));
  router.use(requireRole('client'));
  router.use(express.json({ limit: '16kb' }));

  router.get('/', async (request, response) => {
    const bookings = await Booking.find({ owner: request.user._id }).sort({ startsAt: -1, _id: -1 });
    response.json({ bookings: bookings.map((booking) => describeBooking(booking)) });
  });

  router.get('/:id', async (request, response) => {
    const { id } = request.params;
    if (!isId(id)) return response.status(400).json({ message: 'L’identifiant de réservation est invalide.' });
    const booking = await Booking.findOne({ _id: id, owner: request.user._id });
    if (!booking) return response.status(404).json({ message: 'Cette réservation est introuvable.' });
    response.json({ booking: describeBooking(booking, { includeHistory: true }) });
  });

  router.post('/', async (request, response) => {
    const body = request.body;
    if (!body || Object.keys(body).some((field) => !bookingFields.has(field))
      || ![body.vehicleId, body.serviceId, body.packageId, body.centerId].every(isId)
      || (body.requestId !== undefined && (typeof body.requestId !== 'string' || !requestIdPattern.test(body.requestId)))
      || (body.expectedPriceMad !== undefined && (!Number.isFinite(body.expectedPriceMad) || body.expectedPriceMad < 0))) {
      return response.status(400).json({ message: 'Les données de réservation sont invalides.' });
    }
    const timestamp = parseBookingStart(body.startsAt);
    if (timestamp === null) return response.status(400).json({ message: 'La date ou l’heure sélectionnée est invalide.' });

    const owner = request.user._id;
    const { vehicleId, serviceId, packageId, centerId } = body;
    const requestId = body.requestId?.toLowerCase();
    const replay = requestId ? await Booking.findOne({ owner, requestId }) : null;
    if (replay) return sendReplay(response, replay, body, timestamp);

    const now = Date.now();
    const date = bookingDate(timestamp);
    if (timestamp <= now || !isBookableDate(date, now)) {
      return response.status(400).json({ message: 'Choisissez un créneau futur dans les 30 prochains jours.' });
    }

    const vehicle = await Vehicle.findOne({ _id: vehicleId, owner });
    if (!vehicle) return response.status(404).json({ message: 'Ce véhicule est introuvable dans votre garage.' });
    const offer = await findOffer(serviceId, packageId);
    if (!offer) return response.status(404).json(missingFormula);
    const { service, formula } = offer;
    const center = await ServiceCenter.findOne(matchingCenter(service, centerId));
    if (!center) return response.status(404).json(missingCenter);
    if (body.expectedPriceMad !== undefined && body.expectedPriceMad !== formula.priceMad) {
      return response.status(409).json({ message: 'Le prix a changé. Consultez de nouveau les créneaux avant de confirmer.', code: 'price_changed' });
    }

    const slot = offeredSlots(center, date, formula.durationMinutes, now).find(({ startsAt }) => startsAt.getTime() === timestamp);
    if (!slot || timestamp <= Date.now()) return response.status(409).json(unavailable);

    for (let lane = 1; lane <= center.capacity; lane += 1) {
      if (!await ServiceCenter.exists({ ...matchingCenter(service, centerId), updatedAt: center.updatedAt ?? { $exists: false } })) {
        return response.status(409).json(changedCenter);
      }
      try {
        const changedAt = new Date();
        const booking = await Booking.create({
          ...slot, owner, requestId, lane, vehicle: vehicle._id, service: service._id, packageId: formula._id, center: center._id,
          statusHistory: [confirmationEvent({ owner, changedAt, actorName: request.user.fullName })],
          notificationOutbox: [{ status: 'confirmed', changedAt }],
          durationMinutes: formula.durationMinutes, priceMad: formula.priceMad, demoPricing: service.demoPricing, demoCenter: center.demo,
          vehicleName: vehicleDisplayName(vehicle.make, vehicle.model), vehiclePlate: vehicle.plate, serviceName: service.name, packageName: formula.name,
          centerName: center.name, centerCity: center.city, centerAddress: center.address,
        });
        await deliverBookingNotifications(booking._id);
        return response.status(201).json({ booking: describeBooking(booking) });
      } catch (error) {
        if (error.code !== 11000) throw error;
        const prior = requestId ? await Booking.findOne({ owner, requestId }) : null;
        if (prior) return sendReplay(response, prior, body, timestamp);
        if (error.keyPattern?.vehicle) {
          return response.status(409).json({ message: 'Ce véhicule est déjà réservé sur cet horaire.', code: 'vehicle_unavailable' });
        }
        if (!error.keyPattern?.center) throw error;
      }
    }
    return response.status(409).json(unavailable);
  });

  return router;
}
