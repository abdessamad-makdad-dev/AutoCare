import express, { Router } from 'express';
import { isObjectIdOrHexString } from 'mongoose';
import { requireUser, sessionRequestPolicy } from '../auth/request-policy.js';
import { Vehicle } from '../models/vehicle.js';
import { validateVehicle } from './validation.js';

const notFound = { message: 'Ce véhicule est introuvable dans votre garage.' };

function scopedVehicle(request) {
  return { _id: request.params.id, owner: request.user._id };
}

function publicVehicle(vehicle) {
  const { id, make, model, year, plate, mileage, vehicleType, fuelType, transmission, photoType, createdAt, updatedAt } = vehicle;
  return {
    id, make, model, year, plate, createdAt, updatedAt,
    mileage: mileage ?? null,
    vehicleType: vehicleType ?? null,
    fuelType: fuelType ?? null,
    transmission: transmission ?? null,
    photoUrl: photoType ? `/api/vehicles/${id}/photo?v=${updatedAt.getTime()}` : null,
  };
}

export function createVehicleRouter({ allowedOrigins, sessions }) {
  const router = Router();
  router.use(sessions.middleware, requireUser, sessionRequestPolicy({ allowedOrigins, sessions }));
  router.use(express.json({ limit: '1450kb' }));

  router.param('id', (_request, response, next, id) => {
    if (!isObjectIdOrHexString(id)) return response.status(400).json({ message: 'L’identifiant du véhicule est invalide.' });
    next();
  });

  router.get('/', async (request, response) => {
    const vehicles = await Vehicle.find({ owner: request.user._id }).sort({ createdAt: -1, _id: -1 });
    response.json({ vehicles: vehicles.map(publicVehicle) });
  });

  router.post('/', async (request, response) => {
    const { values, ...error } = await validateVehicle(request.body, false);
    if (!values) return response.status(400).json(error);

    const vehicle = await Vehicle.create({ ...values, owner: request.user._id });
    response.status(201).json({ vehicle: publicVehicle(vehicle) });
  });

  router.get('/:id/photo', async (request, response) => {
    const vehicle = await Vehicle.findOne(scopedVehicle(request)).select('photoType +photoData');
    if (!vehicle?.photoData || !vehicle.photoType) return response.status(404).json(notFound);

    response.set('X-Content-Type-Options', 'nosniff');
    response.set('Cross-Origin-Resource-Policy', 'same-origin');
    response.type(vehicle.photoType).send(Buffer.from(vehicle.photoData));
  });

  router.get('/:id', async (request, response) => {
    const vehicle = await Vehicle.findOne(scopedVehicle(request));
    if (!vehicle) return response.status(404).json(notFound);
    response.json({ vehicle: publicVehicle(vehicle) });
  });

  router.patch('/:id', async (request, response) => {
    const { values, ...error } = await validateVehicle(request.body, true);
    if (!values) return response.status(400).json(error);

    const vehicle = await Vehicle.findOneAndUpdate(scopedVehicle(request), { $set: values }, {
      returnDocument: 'after', runValidators: true,
    });
    if (!vehicle) return response.status(404).json(notFound);
    response.json({ vehicle: publicVehicle(vehicle) });
  });

  router.delete('/:id', async (request, response) => {
    const { deletedCount } = await Vehicle.deleteOne(scopedVehicle(request));
    if (!deletedCount) return response.status(404).json(notFound);
    response.sendStatus(204);
  });

  return router;
}
