import sharp from 'sharp';
import { fuelTypes, maximumMileage, maximumPhotoBytes, maximumVehicleYear, minimumVehicleYear, transmissions, vehicleTypes } from '../../../shared/vehicles.mjs';

const requiredText = { make: ['La marque', 60], model: ['Le modèle', 80] };
const optionalOptions = {
  vehicleType: [vehicleTypes, 'Choisissez un type de véhicule valide.'],
  fuelType: [fuelTypes, 'Choisissez une énergie valide.'],
  transmission: [transmissions, 'Choisissez une transmission valide.'],
};
const acceptedFields = new Set([...Object.keys(requiredText), ...Object.keys(optionalOptions), 'plate', 'year', 'mileage', 'photo']);

async function decodePhoto(photo) {
  const match = typeof photo === 'string' && /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/]+={0,2})$/.exec(photo);
  if (!match) return null;

  const [, type, encoded] = match;
  const data = Buffer.from(encoded, 'base64');
  if (data.length > maximumPhotoBytes || data.toString('base64') !== encoded) return null;

  const matchesSignature = {
    'image/jpeg': data.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff])),
    'image/png': data.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex')),
    'image/webp': data.toString('ascii', 0, 4) === 'RIFF' && data.toString('ascii', 8, 12) === 'WEBP',
  };
  if (!matchesSignature[type]) return null;
  try {
    const image = sharp(data, { limitInputPixels: 24_000_000, failOn: 'warning' });
    const { format, pages = 1 } = await image.metadata();
    if (`image/${format}` !== type || pages !== 1) return null;
    await image.stats();
    return { photoType: type, photoData: data };
  } catch {
    return null;
  }
}

export async function validateVehicle(body, partial) {
  if (!body || typeof body !== 'object' || Array.isArray(body) || !Object.keys(body).length) {
    return { message: 'Renseignez les informations du véhicule.' };
  }
  if (Object.keys(body).some((key) => !acceptedFields.has(key))) {
    return { message: 'La requête contient un champ inconnu ou non modifiable.' };
  }

  const values = {};
  const fields = {};
  const required = (key) => !partial || Object.hasOwn(body, key);

  for (const [key, [label, limit]] of Object.entries(requiredText)) {
    if (!required(key)) continue;
    const value = typeof body[key] === 'string' ? body[key].trim() : '';
    if (!value || value.length > limit) fields[key] = `${label} doit contenir entre 1 et ${limit} caractères.`;
    else values[key] = value;
  }

  if (required('plate')) {
    const plate = typeof body.plate === 'string' ? body.plate.trim().replace(/\s+/gu, ' ').toUpperCase() : '';
    if (plate.length < 2 || plate.length > 24 || !/^[\p{L}\p{N} .|\-]+$/u.test(plate) || !/[\p{L}\p{N}]/u.test(plate)) {
      fields.plate = 'Saisissez une immatriculation valide (2 à 24 caractères).';
    } else values.plate = plate;
  }

  if (required('year')) {
    const maxYear = maximumVehicleYear();
    if (!Number.isInteger(body.year) || body.year < minimumVehicleYear || body.year > maxYear) {
      fields.year = `Saisissez une année entière entre ${minimumVehicleYear} et ${maxYear}.`;
    } else values.year = body.year;
  }

  if (Object.hasOwn(body, 'mileage')) {
    const { mileage } = body;
    if (mileage !== null && (!Number.isInteger(mileage) || mileage < 0 || mileage > maximumMileage)) {
      fields.mileage = 'Saisissez un kilométrage entier entre 0 et 9 999 999 km.';
    } else values.mileage = mileage;
  }

  for (const [key, [options, message]] of Object.entries(optionalOptions)) {
    if (!Object.hasOwn(body, key)) continue;
    if (body[key] !== null && !options.includes(body[key])) fields[key] = message;
    else values[key] = body[key];
  }

  if (Object.hasOwn(body, 'photo')) {
    const photo = body.photo === null ? { photoType: null, photoData: null } : await decodePhoto(body.photo);
    if (!photo) fields.photo = 'Choisissez une photo JPEG, PNG ou WebP fixe de 1 Mo et 24 mégapixels maximum.';
    else Object.assign(values, photo);
  }

  return Object.keys(fields).length ? { message: 'Vérifiez les champs du formulaire.', fields } : { values };
}
