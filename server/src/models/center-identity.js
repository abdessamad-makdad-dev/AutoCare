import mongoose from 'mongoose';

const { ObjectId } = mongoose.Schema.Types;
const asset = new mongoose.Schema({
  data: { type: Buffer, required: true, select: false },
  digest: { type: String, required: true },
}, { _id: false });

const schema = new mongoose.Schema({
  center: { type: ObjectId, ref: 'ServiceCenter', required: true, immutable: true },
  version: { type: Number, required: true, immutable: true },
  author: { type: ObjectId, ref: 'User', required: true, immutable: true },
  authorName: { type: String, required: true, immutable: true },
  at: { type: Date, required: true, immutable: true },
  email: { type: String, immutable: true },
  phone: { type: String, immutable: true },
  professional: {
    type: new mongoose.Schema({ type: String, value: String, verifiedAt: Date, verifiedBy: ObjectId }, { _id: false }),
    immutable: true,
  },
  logo: { type: asset, immutable: true },
  stamp: { type: asset, immutable: true },
  changes: { type: [String], required: true, immutable: true },
});

schema.index({ center: 1, version: -1 }, { unique: true });

export const CenterIdentity = mongoose.model('CenterIdentity', schema);
