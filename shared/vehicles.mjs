export const vehicleTypes = ['Citadine', 'Berline', 'Break', 'SUV', 'Coupé', 'Cabriolet', 'Monospace', 'Utilitaire', 'Pick-up', 'Autre'];
export const fuelTypes = ['Essence', 'Diesel', 'Hybride', 'Électrique', 'GPL', 'Autre'];
export const transmissions = ['Manuelle', 'Automatique', 'Autre'];
export const minimumVehicleYear = 1886;
export const maximumVehicleYear = () => new Date().getFullYear() + 1;
export const maximumMileage = 9_999_999;
export const maximumPhotoBytes = 1024 * 1024;
export const photoTypes = ['image/jpeg', 'image/png', 'image/webp'];

const vehicleInitialisms = new Set(['amg', 'bmw', 'byd', 'ds', 'gti', 'mg', 'rs', 'tdi', 'tsi']);
const nameParts = (value) => value.trim().split(/\s+/u).filter(Boolean);
const comparable = (value) => value.normalize('NFC').toLocaleLowerCase('fr');

function samePrefix(parts, prefix, offset = 0) {
  return prefix.every((part, index) => comparable(part) === comparable(parts[offset + index]));
}

function formatName(parts) {
  return parts.map((part) => {
    if (part !== part.toLocaleLowerCase('fr')) return part;
    return part.split('-').map((word) => vehicleInitialisms.has(word)
      ? word.toLocaleUpperCase('fr') : word.replace(/^\p{L}/u, (first) => first.toLocaleUpperCase('fr'))).join('-');
  }).join(' ');
}

export function vehicleDisplayName(make, model) {
  const brand = nameParts(make);
  const series = nameParts(model);
  const repeatedBrand = brand.length > 0 && series.length > brand.length && samePrefix(series, brand);
  return formatName([...brand, ...series.slice(repeatedBrand ? brand.length : 0)]);
}

export function storedVehicleDisplayName(name) {
  const parts = nameParts(name);
  // Old bookings stored the two fields as one string. Fold an exact repeated leading phrase only when a model remains.
  for (let size = 1; size * 2 < parts.length; size += 1) {
    if (samePrefix(parts, parts.slice(0, size), size)) return formatName(parts.slice(size));
  }
  return formatName(parts);
}
