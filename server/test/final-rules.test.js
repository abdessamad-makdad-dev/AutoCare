import assert from 'node:assert/strict';
import { test } from 'node:test';
import { storedVehicleDisplayName, vehicleDisplayName } from '../../shared/vehicles.mjs';
import { configuredOrigins } from '../src/app-origin.js';
import { bookingDate } from '../src/bookings/availability.js';

test('les libellés normalisent les répétitions exactes et préservent les désignations utiles', () => {
  assert.equal(vehicleDisplayName('volkswagen', 'volkswagen golf 8 r-line'), 'Volkswagen Golf 8 R-Line');
  assert.equal(storedVehicleDisplayName('volkswagen volkswagen golf 8 r-line'), 'Volkswagen Golf 8 R-Line');
  assert.equal(vehicleDisplayName('land rover', 'Land Rover Range Rover'), 'Land Rover Range Rover');
  assert.equal(storedVehicleDisplayName('land rover land rover Range Rover'), 'Land Rover Range Rover');
  assert.equal(vehicleDisplayName('bmw', 'M3 Competition'), 'BMW M3 Competition');
  assert.equal(vehicleDisplayName('Ford', 'Fordson'), 'Ford Fordson');
  assert.equal(storedVehicleDisplayName('Mini Mini'), 'Mini Mini');
});

test('le jour du rendez-vous est évalué à Casablanca autour de minuit', () => {
  assert.equal(bookingDate(Date.parse('2025-07-20T22:59:59Z')), '2025-07-20');
  assert.equal(bookingDate(Date.parse('2025-07-20T23:00:00Z')), '2025-07-21');
});

test('APP_ORIGIN conserve les origines locales en développement et exige une origine HTTPS publique en production', () => {
  assert.equal([...configuredOrigins()][0], 'http://127.0.0.1:5173');
  assert.deepEqual([...configuredOrigins('http://localhost:5173')], ['http://localhost:5173']);
  assert.deepEqual([...configuredOrigins('https://autocare.example.org', true)], ['https://autocare.example.org']);
  for (const invalid of [undefined, 'https://localhost', 'https://LOCALHOST.', 'https://app.localhost',
    'https://127.0.0.1', 'https://192.168.1.12', 'https://[::1]', 'https://atelier.local', 'http://autocare.example.org',
    'https://autocare.example.org/chemin', 'https://autocare.example.org/', 'https://user@autocare.example.org']) {
    assert.throws(() => configuredOrigins(invalid, true), /APP_ORIGIN/);
  }
  assert.throws(() => configuredOrigins('ftp://localhost'), /APP_ORIGIN/);
});
