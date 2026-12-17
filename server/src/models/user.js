import mongoose from 'mongoose';

const userSchema = new mongoose.Schema({
  fullName: { type: String, required: true, trim: true, maxlength: 100 },
  email: { type: String, required: true, trim: true, lowercase: true, maxlength: 254, unique: true },
  passwordHash: { type: String, required: true, select: false },
  managedCenter: { type: mongoose.Schema.Types.ObjectId, ref: 'ServiceCenter' },
  credentialVersion: { type: Number, default: 0 },
  notificationPreferences: {
    booking: { type: Boolean, default: true },
    tracking: { type: Boolean, default: true },
  },
}, { timestamps: true });

export const User = mongoose.model('User', userSchema);
