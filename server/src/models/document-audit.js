import mongoose from 'mongoose';

const { ObjectId, Mixed } = mongoose.Schema.Types;
const schema = new mongoose.Schema({
  action: { type: String, enum: ['list', 'view', 'download'], required: true, immutable: true },
  document: { type: ObjectId, ref: 'BookingDocument', immutable: true },
  actor: { type: ObjectId, ref: 'User', required: true, immutable: true },
  actorName: { type: String, required: true, immutable: true },
  at: { type: Date, required: true, immutable: true },
  filters: { type: Mixed, immutable: true },
});

schema.index({ document: 1, at: -1, _id: -1 });

export const DocumentAudit = mongoose.model('DocumentAudit', schema);
