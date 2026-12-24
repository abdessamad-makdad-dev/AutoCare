import { createInterface } from 'node:readline/promises';
import { Writable } from 'node:stream';
import { pathToFileURL } from 'node:url';
import mongoose from 'mongoose';
import { isEmail, normalizeEmail } from '../auth/identity.js';
import { hashPassword } from '../auth/password.js';
import { User } from '../models/user.js';
import { cleanText } from './validation.js';

class BootstrapError extends Error {}

export async function bootstrapAdmin({ fullName, email, password }) {
  const name = cleanText(fullName, 2, 100);
  const address = normalizeEmail(email);
  if (!name || !isEmail(address) || typeof password !== 'string' || password.length < 12 || password.length > 128) {
    throw new BootstrapError('Saisissez un nom et un e-mail valides. Le mot de passe doit contenir de 12 à 128 caractères.');
  }
  await User.createIndexes();
  if (await User.exists({ role: 'admin' })) throw new BootstrapError('Un administrateur existe déjà.');
  try {
    await User.create({
      fullName: name, email: address, passwordHash: await hashPassword(password), role: 'admin', initialAdmin: true,
    });
  } catch (error) {
    if (error.code !== 11000) throw error;
    if (error.keyPattern?.email) throw new BootstrapError('Cette adresse est déjà utilisée. Saisissez une adresse inédite.');
    throw new BootstrapError('Un administrateur existe déjà.');
  }
}

async function runBootstrap() {
  if (!process.stdin.isTTY || !process.stdout.isTTY || process.argv.length !== 2) {
    throw new BootstrapError('Lancez cette commande dans un terminal interactif, sans arguments.');
  }
  if (!process.env.MONGODB_URI) throw new BootstrapError('MONGODB_URI est manquante.');

  await mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 5000 });
  if (await User.exists({ role: 'admin' })) throw new BootstrapError('Un administrateur existe déjà.');
  console.log(`Initialisation du premier administrateur dans la base « ${mongoose.connection.name} ».`);

  let hidden = false;
  const output = new Writable({
    write(chunk, _encoding, callback) {
      if (hidden) callback();
      else process.stdout.write(chunk, callback);
    },
  });
  const terminal = createInterface({ input: process.stdin, output, terminal: true, historySize: 0 });
  const abort = new AbortController();
  terminal.on('SIGINT', () => abort.abort());
  terminal.on('close', () => abort.abort());
  const ask = (label) => terminal.question(label, { signal: abort.signal });
  async function askPassword(label) {
    process.stdout.write(label);
    hidden = true;
    try {
      return await ask('');
    } finally {
      hidden = false;
      process.stdout.write('\n');
    }
  }

  try {
    const fullName = await ask('Nom complet : ');
    const email = await ask('Adresse e-mail : ');
    const password = await askPassword('Mot de passe (12 à 128 caractères) : ');
    const confirmation = await askPassword('Confirmez le mot de passe : ');
    if (confirmation !== password) throw new BootstrapError('Les mots de passe diffèrent.');
    await bootstrapAdmin({ fullName, email, password });
    console.log('Le premier administrateur a été créé.');
  } finally {
    terminal.close();
  }
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  try {
    await runBootstrap();
  } catch (error) {
    const message = error instanceof BootstrapError ? error.message : error.name === 'AbortError'
      ? 'Initialisation annulée.' : `Initialisation impossible (${error.name}).`;
    console.error(message);
    process.exitCode = 1;
  } finally {
    await mongoose.disconnect();
  }
}
