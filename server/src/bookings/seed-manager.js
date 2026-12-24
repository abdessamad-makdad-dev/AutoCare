import { randomBytes } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import mongoose from 'mongoose';
import { hashPassword } from '../auth/password.js';
import { ServiceCenter } from '../models/service-center.js';
import { User } from '../models/user.js';

export async function createDemoManager(centerSlug, email) {
  if (process.env.NODE_ENV === 'production') throw new Error('La création de comptes de démonstration est réservée au développement.');
  const normalized = typeof email === 'string' ? email.trim().toLowerCase() : '';
  if (typeof centerSlug !== 'string' || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(centerSlug)
    || normalized.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized)) {
    throw new Error('Indiquez le slug du centre de démonstration et une adresse e-mail valide.');
  }

  const center = await ServiceCenter.findOne({ slug: centerSlug, active: true, demo: true });
  if (!center) throw new Error('Centre de démonstration actif introuvable. Lancez d’abord le seed des centres.');
  await User.createIndexes();
  const password = randomBytes(24).toString('base64url');

  try {
    const user = await User.create({
      fullName: 'Gestionnaire de démonstration', email: normalized, role: 'manager', managedCenter: center._id,
      passwordHash: await hashPassword(password),
    });
    return { id: user.id, email: normalized, password, centerName: center.name };
  } catch (error) {
    if (error.code === 11000) throw new Error('Cette adresse e-mail est déjà utilisée. Utilisez une adresse inédite.');
    throw error;
  }
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  try {
    if (process.env.NODE_ENV === 'production') throw new Error('La création de comptes de démonstration est réservée au développement.');
    if (!process.env.MONGODB_URI) throw new Error('Renseignez MONGODB_URI dans la configuration locale.');
    const [, , centerSlug, email] = process.argv;
    await mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 5000 });
    const manager = await createDemoManager(centerSlug, email);
    console.log(`Compte de démonstration créé pour ${manager.centerName}.`);
    console.log(`E-mail : ${manager.email}`);
    console.log(`Mot de passe généré : ${manager.password}`);
  } catch (error) {
    console.error(error.constructor === Error ? error.message : `Création impossible (${error.name}).`);
    process.exitCode = 1;
  } finally {
    await mongoose.disconnect();
  }
}
