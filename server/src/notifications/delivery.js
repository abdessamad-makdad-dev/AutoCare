import { bookingStages } from '../../../shared/booking-status.mjs';
import { storedVehicleDisplayName } from '../../../shared/vehicles.mjs';
import { managerAccounts } from '../auth/identity.js';
import { Booking } from '../models/booking.js';
import { Notification } from '../models/notification.js';
import { ServiceCenter } from '../models/service-center.js';
import { User } from '../models/user.js';

const messages = {
  confirmed: (booking) => `Votre rendez-vous pour ${booking.vehicleName} est confirmé à ${booking.centerName}.`,
  vehicle_received: (booking) => `${booking.centerName} a réceptionné votre ${booking.vehicleName}.`,
  in_progress: (booking) => `La prestation « ${booking.serviceName} » a commencé pour votre ${booking.vehicleName}.`,
  quality_check: (booking) => `Votre ${booking.vehicleName} est en cours de contrôle qualité.`,
  completed: (booking) => `La prestation « ${booking.serviceName} » est terminée pour votre ${booking.vehicleName}.`,
  ready_for_pickup: (booking) => `Votre véhicule est prêt à être récupéré auprès du centre ${booking.centerName}.`,
};

async function deliverEvent(booking, event) {
  const { status, changedAt } = event;
  const shared = {
    booking: booking._id, type: status, eventKey: `${booking._id}:${status}`, createdAt: changedAt,
  };
  const preference = status === 'confirmed' ? 'booking' : 'tracking';
  const pickup = status === 'ready_for_pickup';
  const ownerReceives = await User.exists({
    _id: booking.owner, ...(!pickup && { [`notificationPreferences.${preference}`]: { $ne: false } }),
  });
  const destinations = ownerReceives ? [{
    ...shared, recipient: booking.owner, managerCenter: null,
    title: pickup ? 'Votre véhicule est prêt !' : bookingStages.find((stage) => stage.status === status).label,
    message: messages[status](booking),
  }] : [];
  if (status === 'confirmed' && await ServiceCenter.exists({ _id: booking.center, active: true })) {
    const managers = await User.find({
      ...managerAccounts, managedCenter: booking.center, active: { $ne: false }, activationRequired: { $ne: true },
      createdAt: { $lte: changedAt }, 'notificationPreferences.booking': { $ne: false },
    }).select('_id').lean();
    for (const manager of managers) {
      destinations.push({ ...shared, recipient: manager._id, managerCenter: booking.center,
        title: 'Nouvelle réservation', message: `${booking.serviceName} · ${booking.vehicleName} (${booking.vehiclePlate}).` });
    }
  }
  if (destinations.length) await Notification.bulkWrite(destinations.map((notification) => ({ updateOne: {
    filter: { recipient: notification.recipient, eventKey: notification.eventKey },
    update: { $setOnInsert: notification }, upsert: true,
  } })), { ordered: false });

  await Booking.updateOne({ _id: booking._id }, { $pull: { notificationOutbox: { status } } }, { timestamps: false });
}

export async function deliverBookingNotifications(id) {
  try {
    const booking = await Booking.findById(id)
      .select('owner center vehicleName vehiclePlate serviceName centerName +notificationOutbox').lean();
    if (!booking?.notificationOutbox?.length) return;
    const delivery = { ...booking, vehicleName: storedVehicleDisplayName(booking.vehicleName) };
    for (const event of booking.notificationOutbox) await deliverEvent(delivery, event);
  } catch (error) {
    console.error(`Distribution différée des notifications (${error.name}).`);
  }
}

export async function flushNotificationOutbox() {
  const pending = await Booking.find({ 'notificationOutbox.status': { $exists: true } }).select('_id').limit(50).lean();
  await Promise.all(pending.map(({ _id }) => deliverBookingNotifications(_id)));
}

export function startNotificationDelivery() {
  let running = false;
  async function processQueue() {
    if (running) return;
    running = true;
    try { await flushNotificationOutbox(); }
    catch (error) { console.error(`Reprise des notifications impossible (${error.name}).`); }
    finally { running = false; }
  }
  void processQueue();
  setInterval(processQueue, 15_000).unref();
}
