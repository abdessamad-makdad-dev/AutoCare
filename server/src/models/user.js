import mongoose from 'mongoose';

const userSchema = new mongoose.Schema({
  fullName: { type: String, required: true, trim: true, maxlength: 100 },
  email: { type: String, required: true, trim: true, lowercase: true, maxlength: 254, unique: true },
  passwordHash: { type: String, required() { return !this.activationRequired; }, select: false },
  role: { type: String, enum: ['client', 'manager', 'admin'] },
  managedCenter: { type: mongoose.Schema.Types.ObjectId, ref: 'ServiceCenter' },
  active: { type: Boolean, default: true },
  activationRequired: { type: Boolean, default: false },
  activationDigest: { type: String, select: false },
  activationExpiresAt: Date,
  initialAdmin: { type: Boolean, select: false },
  credentialVersion: { type: Number, default: 0 },
  notificationPreferences: {
    booking: { type: Boolean, default: true },
    tracking: { type: Boolean, default: true },
  },
}, { timestamps: true });

userSchema.index({ managedCenter: 1 });
userSchema.index({ activationDigest: 1 }, { unique: true, partialFilterExpression: { activationDigest: { $type: 'string' } } });
userSchema.index({ initialAdmin: 1 }, { unique: true, partialFilterExpression: { initialAdmin: true } });

export const User = mongoose.model('User', userSchema);
