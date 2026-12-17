import mongoose from 'mongoose';
import { bookingStages } from '../../../shared/booking-status.mjs';

const ObjectId = mongoose.Schema.Types.ObjectId;
const notificationSchema = new mongoose.Schema({
  recipient: { type: ObjectId, ref: 'User', required: true },
  managerCenter: { type: ObjectId, ref: 'ServiceCenter', default: null },
  type: { type: String, enum: bookingStages.map(({ status }) => status), required: true },
  title: { type: String, required: true },
  message: { type: String, required: true },
  booking: { type: ObjectId, ref: 'Booking', required: true },
  createdAt: { type: Date, required: true },
  readAt: { type: Date, default: null },
  eventKey: { type: String, required: true },
});

notificationSchema.index({ recipient: 1, eventKey: 1 }, { unique: true });
notificationSchema.index({ recipient: 1, managerCenter: 1, createdAt: -1, _id: -1 });
notificationSchema.index({ recipient: 1, managerCenter: 1, readAt: 1 });

export const Notification = mongoose.model('Notification', notificationSchema);
