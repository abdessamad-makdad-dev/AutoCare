import mongoose from 'mongoose';
import { serviceCategories } from '../../../shared/services.mjs';

const openingSchema = new mongoose.Schema({
  day: { type: Number, required: true, min: 0, max: 6, validate: Number.isInteger },
  opensAt: { type: Number, required: true, min: 0, max: 1425, validate: (value) => value % 15 === 0 },
  closesAt: { type: Number, required: true, min: 15, max: 1440, validate: (value) => value % 15 === 0 },
}, { _id: false });

const centerSchema = new mongoose.Schema({
  slug: { type: String, required: true, unique: true, immutable: true },
  name: { type: String, required: true, trim: true },
  city: { type: String, required: true, trim: true },
  address: { type: String, required: true, trim: true },
  categories: [{ type: String, enum: serviceCategories.map(({ id }) => id) }],
  active: { type: Boolean, default: true },
  demo: { type: Boolean, default: false },
  capacity: { type: Number, required: true, min: 1, max: 20, validate: Number.isInteger },
  availability: {
    type: [openingSchema],
    validate: (windows) => new Set(windows.map(({ day }) => day)).size === windows.length
      && windows.every(({ opensAt, closesAt }) => opensAt < closesAt),
  },
}, { timestamps: true });

export const ServiceCenter = mongoose.model('ServiceCenter', centerSchema);
