import mongoose from 'mongoose';
import { serviceCategories } from '../../../shared/services.mjs';

const duration = { type: Number, min: 1, required: true, validate: Number.isInteger };
const name = { type: String, required: true, trim: true, maxlength: 120 };
const description = { type: String, required: true, trim: true, maxlength: 1200 };

const oilBrandSchema = new mongoose.Schema({
  name,
  viscosity: { type: String, trim: true },
  volumeLitres: { type: Number, min: 0.1 },
}, { _id: false });

const packageSchema = new mongoose.Schema({
  name,
  description,
  priceMad: { type: Number, required: true, min: 0, max: 1_000_000, validate: (value) => Math.round(value * 100) / 100 === value },
  durationMinutes: duration,
  inclusions: {
    type: [{ type: String, required: true, trim: true, maxlength: 180 }],
    validate: (items) => items.length > 0,
  },
  oil: {
    type: new mongoose.Schema({ type: name, brands: [oilBrandSchema] }, { _id: false }),
    default: undefined,
  },
});

const serviceSchema = new mongoose.Schema({
  slug: { type: String, required: true, unique: true, immutable: true, maxlength: 100, match: /^[a-z0-9]+(?:-[a-z0-9]+)*$/ },
  name,
  category: { type: String, required: true, enum: serviceCategories.map(({ id }) => id) },
  description,
  imageUrl: { type: String, trim: true, maxlength: 1000 },
  durationMinutes: duration,
  active: { type: Boolean, default: true },
  demoPricing: { type: Boolean, default: false },
  packages: [packageSchema],
}, { timestamps: true });

serviceSchema.index({ active: 1, category: 1, name: 1 });

export const Service = mongoose.model('Service', serviceSchema);
