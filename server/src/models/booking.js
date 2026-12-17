import mongoose from 'mongoose';
import { bookingStages } from '../../../shared/booking-status.mjs';

const ObjectId = mongoose.Schema.Types.ObjectId;
const text = { type: String, required: true };
const statuses = bookingStages.map(({ status }) => status);

const statusEventSchema = new mongoose.Schema({
  status: { type: String, enum: statuses, required: true },
  changedAt: { type: Date, required: true },
  actor: { type: ObjectId, ref: 'User', required: true },
  actorRole: { type: String, enum: ['client', 'manager'], required: true },
  actorName: String,
}, { _id: false });

const notificationEventSchema = new mongoose.Schema({
  status: { type: String, enum: statuses, required: true },
  changedAt: { type: Date, required: true },
}, { _id: false });

const bookingSchema = new mongoose.Schema({
  owner: { type: ObjectId, ref: 'User', required: true, immutable: true },
  vehicle: { type: ObjectId, ref: 'Vehicle', required: true },
  service: { type: ObjectId, ref: 'Service', required: true },
  packageId: { type: ObjectId, required: true },
  center: { type: ObjectId, ref: 'ServiceCenter', required: true },
  startsAt: { type: Date, required: true },
  endsAt: { type: Date, required: true },
  timeBlocks: { type: [Date], validate: (blocks) => blocks.length > 0 },
  lane: { type: Number, required: true, min: 1, validate: Number.isInteger },
  requestId: String,
  priceMad: { type: Number, required: true, min: 0 },
  durationMinutes: { type: Number, required: true, min: 1, validate: Number.isInteger },
  status: { type: String, enum: statuses, default: 'confirmed' },
  statusHistory: [statusEventSchema],
  notificationOutbox: { type: [notificationEventSchema], select: false },
  paymentMethod: { type: String, enum: ['on-site'], default: 'on-site' },
  demoPricing: { type: Boolean, default: false },
  demoCenter: { type: Boolean, default: false },
  vehicleName: text,
  vehiclePlate: text,
  serviceName: text,
  packageName: text,
  centerName: text,
  centerCity: text,
  centerAddress: text,
}, { timestamps: true });

bookingSchema.index({ center: 1, lane: 1, timeBlocks: 1 }, { unique: true });
bookingSchema.index({ vehicle: 1, timeBlocks: 1 }, { unique: true });
bookingSchema.index({ owner: 1, requestId: 1 }, { unique: true, partialFilterExpression: { requestId: { $type: 'string' } } });
bookingSchema.index({ owner: 1, startsAt: -1, _id: -1 });
bookingSchema.index({ center: 1, startsAt: 1 });
bookingSchema.index({ 'notificationOutbox.status': 1 }, { partialFilterExpression: { 'notificationOutbox.status': { $exists: true } } });

export const Booking = mongoose.model('Booking', bookingSchema);
