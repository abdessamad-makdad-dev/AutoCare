import { serviceCategories } from '../../../shared/services.mjs';

const categories = new Set(serviceCategories.map(({ id }) => id));
export const centerFields = ['name', 'city', 'address', 'categories', 'capacity', 'availability', 'active'];

export function validFields(body, allowed, required = []) {
  return body && typeof body === 'object' && !Array.isArray(body) && Object.keys(body).length > 0
    && Object.keys(body).every((name) => allowed.includes(name))
    && required.every((name) => Object.hasOwn(body, name));
}

export function isId(value) {
  return typeof value === 'string' && /^[a-f0-9]{24}$/i.test(value);
}

export function cleanText(value, min, max) {
  if (typeof value !== 'string' || /[\u0000-\u001f\u007f]/u.test(value)) return '';
  const trimmed = value.trim();
  return trimmed.length >= min && trimmed.length <= max ? trimmed : '';
}

function validOpening(window) {
  const fields = ['day', 'opensAt', 'closesAt'];
  if (!validFields(window, fields, fields)) return false;
  const { day, opensAt, closesAt } = window;
  return [day, opensAt, closesAt].every(Number.isInteger)
    && day >= 0 && day <= 6 && opensAt >= 0 && closesAt <= 1440
    && opensAt < closesAt && opensAt % 15 === 0 && closesAt % 15 === 0;
}

export function readCenter(body) {
  const fields = {};
  const values = { ...body };
  for (const [key, max] of [['name', 120], ['city', 100], ['address', 200]]) {
    if (!Object.hasOwn(body, key)) continue;
    values[key] = cleanText(body[key], 2, max);
    if (!values[key]) fields[key] = `Saisissez entre 2 et ${max} caractères.`;
  }
  if (Object.hasOwn(body, 'slug') && (typeof body.slug !== 'string' || body.slug.length > 80
    || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(body.slug))) {
    fields.slug = 'Utilisez des minuscules, des chiffres et des tirets entre les mots.';
  }
  if (Object.hasOwn(body, 'categories') && (!Array.isArray(body.categories) || !body.categories.length
    || body.categories.length > categories.size || new Set(body.categories).size !== body.categories.length
    || !body.categories.every((category) => categories.has(category)))) {
    fields.categories = 'Sélectionnez au moins une catégorie valide, sans doublon.';
  }
  if (Object.hasOwn(body, 'capacity') && (!Number.isInteger(body.capacity) || body.capacity < 1 || body.capacity > 20)) {
    fields.capacity = 'Indiquez un nombre entier de postes entre 1 et 20.';
  }
  if (Object.hasOwn(body, 'availability') && (!Array.isArray(body.availability) || body.availability.length > 7
    || !body.availability.every(validOpening)
    || new Set(body.availability.map(({ day }) => day)).size !== body.availability.length)) {
    fields.availability = 'Indiquez une plage par jour, par quarts d’heure, avec une fermeture après l’ouverture.';
  }
  if (Object.hasOwn(body, 'active') && typeof body.active !== 'boolean') {
    fields.active = 'Sélectionnez un état valide.';
  }
  return { fields, values };
}
