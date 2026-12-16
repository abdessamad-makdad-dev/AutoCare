import { Router } from 'express';
import { isObjectIdOrHexString } from 'mongoose';
import { serviceCategories } from '../../../shared/services.mjs';
import { requireUser, sessionRequestPolicy } from '../auth/request-policy.js';
import { Service } from '../models/service.js';

function serviceSummary(service) {
  const { id, slug, name, category, description, imageUrl, durationMinutes, demoPricing, packages } = service;
  return {
    id, slug, name, category, description, imageUrl, durationMinutes, demoPricing,
    fromPriceMad: packages.length ? Math.min(...packages.map(({ priceMad }) => priceMad)) : null,
  };
}

export function createServiceRouter({ allowedOrigins, sessions }) {
  const router = Router();
  router.use(sessions.middleware, requireUser, sessionRequestPolicy({ allowedOrigins, sessions }));

  router.get('/', async (request, response) => {
    const { category } = request.query;
    const filter = { active: true };
    if (category !== undefined) {
      if (!serviceCategories.some(({ id }) => id === category)) {
        return response.status(400).json({ message: 'Cette catégorie de services est invalide.' });
      }
      filter.category = category;
    }

    const services = await Service.find(filter)
      .select('slug name category description imageUrl durationMinutes demoPricing packages.priceMad')
      .sort({ category: 1, name: 1, _id: 1 });
    response.json({ services: services.map(serviceSummary) });
  });

  router.get('/:id', async (request, response) => {
    const { id } = request.params;
    const identifier = isObjectIdOrHexString(id) ? { $or: [{ _id: id }, { slug: id }] } : { slug: id };
    const service = await Service.findOne({ ...identifier, active: true });
    if (!service) return response.status(404).json({ message: 'Ce service n’est pas disponible.' });

    const packages = service.packages.map(({ id: packageId, name, description, priceMad, durationMinutes, inclusions, oil }) => ({
      id: packageId, name, description, priceMad, durationMinutes, inclusions, oil,
    }));
    response.json({ service: { ...serviceSummary(service), packages } });
  });

  return router;
}
