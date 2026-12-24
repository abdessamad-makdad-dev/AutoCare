import { bookingTimeZone } from './availability.js';
import { storedVehicleDisplayName } from '../../../shared/vehicles.mjs';

export function confirmationEvent({ owner, changedAt, actorName }) {
  return { status: 'confirmed', changedAt, actor: owner, actorRole: 'client', actorName };
}

export function bookingHistory(booking) {
  // The first release stored the confirmation timestamp on the booking itself.
  return booking.statusHistory.length ? booking.statusHistory : [confirmationEvent({ owner: booking.owner, changedAt: booking.createdAt })];
}

export function describeBooking(booking, { includeHistory = false, includeActors = false } = {}) {
  const { id, vehicleName, vehiclePlate, serviceName, packageName, centerName, centerCity, centerAddress, startsAt, endsAt,
    durationMinutes, priceMad, paymentMethod, status, demoPricing, demoCenter } = booking;
  const returnedAt = status === 'vehicle_returned'
    ? booking.statusHistory.find((event) => event.status === status)?.changedAt : undefined;
  return {
    id, vehicleName: storedVehicleDisplayName(vehicleName), vehiclePlate, serviceName, packageName, centerName, centerCity, centerAddress, startsAt, endsAt,
    durationMinutes, priceMad, paymentMethod, status, demoPricing, demoCenter, timeZone: bookingTimeZone,
    ...(returnedAt && { returnedAt }),
    ...(includeHistory && { statusHistory: bookingHistory(booking).map(({ status, changedAt, actor, actorRole, actorName }) => ({
      status, changedAt, actorRole, ...(includeActors && { actorId: String(actor), actorName }),
    })) }),
  };
}
