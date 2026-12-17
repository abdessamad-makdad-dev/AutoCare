import mongoose from 'mongoose';
import { pathToFileURL } from 'node:url';
import { ServiceCenter } from '../models/service-center.js';

const availability = [1, 2, 3, 4, 5, 6].map((day) => ({ day, opensAt: 9 * 60, closesAt: 18 * 60 }));
const centers = [
  { slug: 'casablanca-centre-demo', name: 'AutoCare Casablanca Centre', city: 'Casablanca', address: 'Quartier Centre, Casablanca', capacity: 1, categories: ['car-wash', 'oil-change', 'maintenance'] },
  { slug: 'casablanca-ouest-demo', name: 'AutoCare Casablanca Ouest', city: 'Casablanca', address: 'Quartier Ouest, Casablanca', capacity: 2, categories: ['car-wash', 'oil-change'] },
  { slug: 'rabat-centre-demo', name: 'AutoCare Rabat Centre', city: 'Rabat', address: 'Quartier Centre, Rabat', capacity: 1, categories: ['oil-change', 'maintenance'] },
];

export async function seedCenters() {
  const now = new Date();
  const documents = centers.map((center) => new ServiceCenter({ ...center, availability, demo: true, createdAt: now, updatedAt: now }));
  await Promise.all(documents.map((center) => center.validate()));
  await ServiceCenter.createIndexes();
  const result = await ServiceCenter.bulkWrite(documents.map((center) => ({
    updateOne: { filter: { slug: center.slug }, update: { $setOnInsert: center.toObject() }, upsert: true, timestamps: false },
  })), { timestamps: false });
  return { inserted: result.upsertedCount, existing: result.matchedCount };
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  try {
    if (!process.env.MONGODB_URI) throw new Error('MONGODB_URI manquante');
    await mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 5000 });
    const { inserted, existing } = await seedCenters();
    console.log(`Centres de démonstration : ${inserted} ajouté(s), ${existing} conservé(s).`);
  } catch (error) {
    console.error(`Impossible d’initialiser les centres de démonstration (${error.name}).`);
    process.exitCode = 1;
  } finally {
    await mongoose.disconnect();
  }
}
