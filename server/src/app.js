import express from 'express';
import mongoose from 'mongoose';
import { configuredOrigins } from './app-origin.js';
import { createAuthRouter } from './auth/routes.js';
import { createVehicleRouter } from './vehicles/routes.js';
import { createServiceRouter } from './services/routes.js';
import { createBookingRouter, createCenterRouter } from './bookings/routes.js';
import { createManagerBookingRouter } from './bookings/manager-routes.js';
import { createDashboardRouter } from './dashboard/routes.js';
import { createNotificationRouter } from './notifications/routes.js';
import { createAccountRouter } from './account/routes.js';
import { createAdminRouter } from './admin/routes.js';
import { createAdminDocumentsRouter, createDocumentVerificationRouter, createPartyDocumentsRouter } from './documents/routes.js';
import { createCenterIdentityRouter } from './documents/center-identity-routes.js';

export function createApp({ allowedOrigins, sessions, secure, bookingNow }) {
  const app = express();

  app.disable('x-powered-by');
  if (secure) app.set('trust proxy', 'loopback');
  const origin = configuredOrigins(allowedOrigins.values().next().value, secure).values().next().value;
  app.use((_request, response, next) => {
    response.set('X-Content-Type-Options', 'nosniff');
    response.set('X-Frame-Options', 'DENY');
    next();
  });

  app.get('/api/health', async (_request, response) => {
    response.set('Cache-Control', 'no-store');

    try {
      await mongoose.connection.db.command({ ping: 1 }, { timeoutMS: 2000 });
      response.json({ status: 'ok', database: 'connected' });
    } catch {
      response.status(503).json({ status: 'unavailable', database: 'unavailable' });
    }
  });

  app.use('/api/auth', express.json({ limit: '16kb' }), createAuthRouter({ allowedOrigins, sessions }));
  app.use('/api/vehicles', createVehicleRouter({ allowedOrigins, sessions }));
  app.use('/api/services', createServiceRouter({ allowedOrigins, sessions }));
  app.use('/api/service-centers', createCenterRouter({ allowedOrigins, sessions }));
  app.use('/api/bookings', createBookingRouter({ allowedOrigins, sessions }));
  app.use('/api/manager/bookings', createManagerBookingRouter({ allowedOrigins, sessions, now: bookingNow }));
  app.use('/api/dashboard', createDashboardRouter({ allowedOrigins, sessions }));
  app.use('/api/notifications', createNotificationRouter({ allowedOrigins, sessions }));
  app.use('/api/account', createAccountRouter({ allowedOrigins, sessions }));
  const documentConfig = { allowedOrigins, sessions, origin };
  app.use('/api/documents/client', createPartyDocumentsRouter(documentConfig, 'client'));
  app.use('/api/documents/manager', createPartyDocumentsRouter(documentConfig, 'manager'));
  app.use('/api/documents/verify', createDocumentVerificationRouter());
  app.use('/api/admin/documents', createAdminDocumentsRouter(documentConfig));
  app.use('/api/admin/center-identities', createCenterIdentityRouter(documentConfig));
  app.use('/api/admin', createAdminRouter({ allowedOrigins, sessions }));
  app.use((error, _request, response, next) => {
    if (response.headersSent) return next(error);
    response.set('Cache-Control', 'no-store');

    if (error.status === 400) {
      return response.status(400).json({ message: 'Le corps de la requête est invalide.' });
    }
    if (error.status === 413) {
      return response.status(413).json({ message: 'Le corps de la requête est trop volumineux.' });
    }
    if (error.status === 415) {
      return response.status(415).json({ message: 'Le format de la requête n’est pas pris en charge.' });
    }
    console.error(`Erreur API (${error.name}).`);
    response.status(500).json({ message: 'Une erreur est survenue. Réessayez dans un instant.' });
  });

  return app;
}
