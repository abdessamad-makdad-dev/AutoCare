import mongoose from 'mongoose';
import { createApp } from './app.js';
import { configuredOrigins } from './app-origin.js';
import { createSessionConfig } from './auth/session.js';
import { User } from './models/user.js';
import { Vehicle } from './models/vehicle.js';
import { Service } from './models/service.js';
import { Booking } from './models/booking.js';
import { ServiceCenter } from './models/service-center.js';
import { Notification } from './models/notification.js';
import { BookingDocument } from './models/booking-document.js';
import { CenterIdentity } from './models/center-identity.js';
import { DocumentAudit } from './models/document-audit.js';
import { startNotificationDelivery } from './notifications/delivery.js';

const host = '127.0.0.1';
const port = Number(process.env.API_PORT ?? '3000');
const mongoUri = process.env.MONGODB_URI;
const secret = process.env.SESSION_SECRET ?? '';
const secure = process.env.NODE_ENV === 'production';
const appOrigin = process.env.APP_ORIGIN;

if (!mongoUri) {
  console.error('Renseignez MONGODB_URI dans server/.env ou dans l’environnement.');
  process.exit(1);
}

if (!Number.isInteger(port) || port < 1 || port > 65535) {
  console.error('API_PORT doit être un entier compris entre 1 et 65535.');
  process.exit(1);
}

if (Buffer.byteLength(secret) < 32) {
  console.error('Générez SESSION_SECRET et renseignez-le dans server/.env ou dans l’environnement.');
  process.exit(1);
}

let allowedOrigins;
try {
  allowedOrigins = configuredOrigins(appOrigin, secure);
} catch (error) {
  console.error(error.message);
  process.exit(1);
}

try {
  await mongoose.connect(mongoUri, { serverSelectionTimeoutMS: 5000 });
} catch (error) {
  console.error(`Connexion MongoDB impossible (${error.name}). Vérifiez MONGODB_URI et la disponibilité du serveur.`);
  process.exit(1);
}

let sessions;
try {
  await Promise.all([User, Vehicle, Service, ServiceCenter, Booking, Notification, BookingDocument, CenterIdentity, DocumentAudit]
    .map((model) => model.createIndexes()));
  sessions = await createSessionConfig({ connection: mongoose.connection, secret, secure });
} catch (error) {
  console.error(`Initialisation du stockage AutoCare impossible (${error.name}).`);
  await mongoose.disconnect();
  process.exit(1);
}

const app = createApp({ allowedOrigins, sessions, secure });
app.listen(port, host, async (error) => {
  if (error) {
    console.error(`Démarrage de l’API impossible (${error.code ?? error.name}).`);
    process.exitCode = 1;
    await mongoose.disconnect();
    return;
  }

  console.log(`API AutoCare disponible sur http://${host}:${port}`);
  startNotificationDelivery();
});
