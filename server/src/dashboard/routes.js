import { Router } from 'express';
import { requireUser, sessionRequestPolicy } from '../auth/request-policy.js';
import { roleOf } from '../auth/identity.js';
import { bookingDate, bookingTimeZone } from '../bookings/availability.js';
import { describeBooking } from '../bookings/presentation.js';
import { Booking } from '../models/booking.js';
import { ServiceCenter } from '../models/service-center.js';
import { Vehicle } from '../models/vehicle.js';

const underwayStatuses = ['vehicle_received', 'in_progress', 'quality_check'];
const completedStatuses = ['completed', 'ready_for_pickup', 'vehicle_returned'];

async function clientDashboard(owner) {
  const now = new Date();
  const [vehicles, reservations, next, active, readyForPickup, recent] = await Promise.all([
    Vehicle.countDocuments({ owner }),
    Booking.countDocuments({ owner }),
    Booking.findOne({ owner, status: 'confirmed', startsAt: { $gte: now } }).sort({ startsAt: 1, _id: 1 }),
    Booking.find({ owner, status: { $in: underwayStatuses } }).sort({ startsAt: 1, _id: 1 }).limit(5),
    Booking.find({ owner, status: 'ready_for_pickup' }).sort({ startsAt: 1, _id: 1 }).limit(5),
    Booking.find({ owner, $or: [{ status: { $in: ['completed', 'vehicle_returned'] } }, { status: 'confirmed', startsAt: { $lt: now } }] })
      .sort({ startsAt: -1, _id: -1 }).limit(5),
  ]);
  return {
    vehicles, reservations, next: next ? describeBooking(next) : null,
    active: active.map((booking) => describeBooking(booking)),
    readyForPickup: readyForPickup.map((booking) => describeBooking(booking)),
    recent: recent.map((booking) => describeBooking(booking)),
  };
}

async function managerDashboard(center) {
  const today = bookingDate(Date.now());
  const todayMatch = { $eq: [{ $dateToString: { format: '%Y-%m-%d', date: '$startsAt', timezone: bookingTimeZone } }, today] };
  const statusIs = (status) => ({ $eq: ['$status', status] });
  const [counts, appointments] = await Promise.all([
    Booking.aggregate([
      { $match: { center: center._id } },
      { $group: {
        _id: null,
        todayCount: { $sum: { $cond: [todayMatch, 1, 0] } },
        expectedVehicles: { $addToSet: { $cond: [{ $and: [todayMatch, statusIs('confirmed')] }, '$vehicle', null] } },
        underway: { $sum: { $cond: [{ $in: ['$status', underwayStatuses] }, 1, 0] } },
        completed: { $sum: { $cond: [{ $in: ['$status', completedStatuses] }, 1, 0] } },
        readyForPickup: { $sum: { $cond: [statusIs('ready_for_pickup'), 1, 0] } },
        returned: { $sum: { $cond: [statusIs('vehicle_returned'), 1, 0] } },
      } },
      { $project: {
        _id: 0, todayCount: 1, expected: { $size: { $setDifference: ['$expectedVehicles', [null]] } },
        underway: 1, completed: 1, readyForPickup: 1, returned: 1,
      } },
    ]),
    Booking.find({ center: center._id }).sort({ createdAt: -1, _id: -1 }).limit(8),
  ]);
  return {
    center: { name: center.name, city: center.city }, today,
    counts: counts[0] ?? { todayCount: 0, expected: 0, underway: 0, completed: 0, readyForPickup: 0, returned: 0 },
    appointments: appointments.map((booking) => describeBooking(booking)),
  };
}

export function createDashboardRouter(config) {
  const router = Router();
  router.use(config.sessions.middleware, requireUser, sessionRequestPolicy(config));
  router.get('/', async (request, response) => {
    const role = roleOf(request.user);
    if (role === 'client') return response.json(await clientDashboard(request.user._id));
    if (role === 'admin') return response.status(403).json({ message: 'Utilisez la console d’administration.' });
    const center = request.user.managedCenter && await ServiceCenter.findById(request.user.managedCenter);
    if (!center) return response.status(403).json({ message: 'Votre centre n’est pas disponible.' });
    response.json(await managerDashboard(center));
  });
  return router;
}
