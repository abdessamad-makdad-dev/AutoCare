import mongoose from 'mongoose';
import { fuelTypes, maximumMileage, maximumVehicleYear, minimumVehicleYear, photoTypes, transmissions, vehicleTypes } from '../../../shared/vehicles.mjs';

const vehicleSchema = new mongoose.Schema({
  owner: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, immutable: true },
  make: { type: String, required: true, trim: true, maxlength: 60 },
  model: { type: String, required: true, trim: true, maxlength: 80 },
  year: { type: Number, required: true, min: minimumVehicleYear, validate: (value) => Number.isInteger(value) && value <= maximumVehicleYear() },
  plate: { type: String, required: true, maxlength: 24 },
  mileage: { type: Number, min: 0, max: maximumMileage, validate: (value) => value === null || Number.isInteger(value) },
  vehicleType: { type: String, enum: vehicleTypes },
  fuelType: { type: String, enum: fuelTypes },
  transmission: { type: String, enum: transmissions },
  photoType: { type: String, enum: photoTypes },
  photoData: { type: Buffer, select: false },
}, { timestamps: true });

vehicleSchema.index({ owner: 1, createdAt: -1, _id: -1 });

export const Vehicle = mongoose.model('Vehicle', vehicleSchema);
