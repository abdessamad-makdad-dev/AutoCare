import mongoose from 'mongoose';
import { pathToFileURL } from 'node:url';
import { Service } from '../models/service.js';
import demoCatalog from './demo-catalog.json' with { type: 'json' };

export async function seedServices() {
  const now = new Date();
  const documents = demoCatalog.map((entry) => new Service({
    ...entry, active: true, demoPricing: true, createdAt: now, updatedAt: now,
  }));
  await Promise.all(documents.map((service) => service.validate()));
  await Service.createIndexes();

  const result = await Service.bulkWrite(documents.map((service) => ({
    updateOne: {
      filter: { slug: service.slug },
      update: { $setOnInsert: service.toObject() },
      upsert: true,
      timestamps: false,
    },
  })), { timestamps: false });

  return { inserted: result.upsertedCount, existing: result.matchedCount };
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  try {
    if (!process.env.MONGODB_URI) throw new Error('MONGODB_URI manquante');
    await mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 5000 });
    const { inserted, existing } = await seedServices();
    console.log(`Catalogue de démonstration : ${inserted} service(s) ajouté(s), ${existing} conservé(s).`);
  } catch (error) {
    console.error(`Impossible d’initialiser le catalogue. Vérifiez la connexion MongoDB et les données de démonstration (${error.name}).`);
    process.exitCode = 1;
  } finally {
    await mongoose.disconnect();
  }
}
