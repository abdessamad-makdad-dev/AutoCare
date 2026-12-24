import { randomBytes } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import mongoose from 'mongoose';
import { hashPassword } from '../auth/password.js';
import { interactiveTerminal } from '../auth/terminal.js';
import { ServiceCenter } from '../models/service-center.js';
import { User } from '../models/user.js';

class DemoManagerError extends Error {}

export async function createDemoManager(centerSlug, email, password = randomBytes(24).toString('base64url')) {
  if (process.env.NODE_ENV === 'production') throw new DemoManagerError('La création de comptes de démonstration est réservée au développement.');
  const normalized = typeof email === 'string' ? email.trim().toLowerCase() : '';
  if (typeof centerSlug !== 'string' || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(centerSlug)
    || normalized.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized)) {
    throw new DemoManagerError('Indiquez le slug du centre de démonstration et une adresse e-mail valide.');
  }
  if (typeof password !== 'string' || password.length < 12 || password.length > 128) {
    throw new DemoManagerError('Choisissez un mot de passe de 12 à 128 caractères.');
  }

  const center = await ServiceCenter.findOne({ slug: centerSlug, active: true, demo: true });
  if (!center) throw new DemoManagerError('Centre de démonstration actif introuvable. Lancez d’abord le seed des centres.');
  await User.createIndexes();

  try {
    const user = await User.create({
      fullName: 'Gestionnaire de démonstration', email: normalized, role: 'manager', managedCenter: center._id,
      passwordHash: await hashPassword(password),
    });
    return { id: user.id, email: normalized, password, centerName: center.name };
  } catch (error) {
    if (error.code === 11000) throw new DemoManagerError('Cette adresse e-mail est déjà utilisée. Utilisez une adresse inédite.');
    throw error;
  }
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  try {
    if (process.env.NODE_ENV === 'production') throw new DemoManagerError('La création de comptes de démonstration est réservée au développement.');
    if (!process.env.MONGODB_URI) throw new DemoManagerError('Renseignez MONGODB_URI dans la configuration locale.');
    if (!process.stdin.isTTY || !process.stdout.isTTY || process.argv.length !== 4) {
      throw new DemoManagerError('Lancez cette commande dans un terminal interactif avec le slug du centre et l’e-mail du gestionnaire.');
    }
    const [, , centerSlug, email] = process.argv;
    const { askPassword, close } = interactiveTerminal();
    let password;
    try {
      password = await askPassword('Mot de passe (12 à 128 caractères) : ');
      if (password !== await askPassword('Confirmez le mot de passe : ')) throw new DemoManagerError('Les mots de passe diffèrent.');
    } finally {
      close();
    }
    await mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 5000 });
    await createDemoManager(centerSlug, email, password);
    console.log('Compte de démonstration créé.');
  } catch (error) {
    console.error(error instanceof DemoManagerError ? error.message : error.name === 'AbortError'
      ? 'Création annulée.' : `Création impossible (${error.name}).`);
    process.exitCode = 1;
  } finally {
    await mongoose.disconnect();
  }
}
