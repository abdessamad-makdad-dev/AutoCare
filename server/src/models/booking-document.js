import mongoose from 'mongoose';

const { ObjectId, Mixed } = mongoose.Schema.Types;
const signature = new mongoose.Schema({
  user: { type: ObjectId, ref: 'User', required: true },
  name: { type: String, required: true },
  at: { type: Date, required: true },
  version: { type: Number, required: true },
  digest: { type: String, required: true },
  strokes: { type: [[[Number]]], required: true },
}, { _id: false });

const schema = new mongoose.Schema({
  booking: { type: ObjectId, ref: 'Booking', required: true, unique: true, immutable: true },
  owner: { type: ObjectId, ref: 'User', required: true, immutable: true },
  center: { type: ObjectId, ref: 'ServiceCenter', required: true, immutable: true },
  reference: { type: String, required: true, unique: true, immutable: true },
  verificationId: { type: String, required: true, unique: true, immutable: true },
  issuedAt: { type: Date, required: true, immutable: true },
  issuedDay: { type: String, required: true, immutable: true },
  preparedBy: { type: ObjectId, ref: 'User', required: true, immutable: true },
  preparedByName: { type: String, required: true, immutable: true },
  version: { type: Number, default: 1, immutable: true },
  snapshot: { type: Mixed, required: true, immutable: true },
  contentDigest: { type: String, required: true, immutable: true },
  status: { type: String, enum: ['pending', 'partial', 'signed'], default: 'pending' },
  signatures: { manager: signature, client: signature },
  finalizedAt: Date,
  pdfDigest: String,
  finalPdf: { type: Buffer, select: false },
}, { minimize: false });

schema.index({ issuedAt: -1, _id: -1 });
schema.index({ center: 1, issuedAt: -1, _id: -1 });

export const BookingDocument = mongoose.model('BookingDocument', schema);
