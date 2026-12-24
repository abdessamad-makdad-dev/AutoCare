import { createHash, randomBytes } from 'node:crypto';
import { storedVehicleDisplayName } from '../../../shared/vehicles.mjs';
import { bookingDate } from '../bookings/availability.js';
import { CenterIdentity } from '../models/center-identity.js';
import { User } from '../models/user.js';

export function sha256(value) {
  return createHash('sha256').update(value).digest('hex');
}

function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.keys(value).sort().map((key) => [key, canonical(value[key])]));
  }
  return value;
}

export function contentDigest(version, snapshot) {
  return sha256(JSON.stringify(canonical({ version, snapshot })));
}

export async function documentContent(booking, center, manager, origin) {
  const events = booking.statusHistory;
  const returned = events.find(({ status, actorRole }) => status === 'vehicle_returned' && actorRole === 'manager');
  if (!returned?.changedAt || !returned.actor) return null;
  const completed = events.find(({ status }) => status === 'completed');
  const [owner, returnManager, identity] = await Promise.all([
    User.findById(booking.owner).select('fullName'),
    returned.actorName ? null : User.findById(returned.actor).select('fullName'),
    CenterIdentity.findOne({ center: center.id }).sort({ version: -1 }),
  ]);
  if (!owner) return null;

  const issuedAt = new Date();
  const reference = `AC-${randomBytes(12).toString('hex').toUpperCase()}`;
  const verificationId = randomBytes(24).toString('base64url');
  const verificationUrl = new URL(`/verification/${verificationId}`, origin).href;
  const demo = Boolean(center.demo || booking.demoCenter);
  const snapshot = {
    reference, verificationUrl, demo, demoPricing: Boolean(booking.demoPricing), issuedAt: issuedAt.toISOString(),
    center: {
      id: center.id, name: center.name, city: center.city, address: center.address,
      email: identity?.email ?? null, phone: identity?.phone ?? null,
      professional: identity?.professional?.verifiedAt && identity.professional.verifiedBy
        ? { type: identity.professional.type, value: identity.professional.value } : null,
      identityId: identity?.id ?? null, identityVersion: identity?.version ?? null,
      logoDigest: identity?.logo?.digest ?? null, stampDigest: demo ? null : identity?.stamp?.digest ?? null,
    },
    clientName: owner.fullName, bookingId: booking.id, vehicleName: storedVehicleDisplayName(booking.vehicleName), vehiclePlate: booking.vehiclePlate,
    serviceName: booking.serviceName, packageName: booking.packageName, startsAt: booking.startsAt.toISOString(),
    priceMad: booking.priceMad, completedAt: completed?.changedAt?.toISOString() ?? null,
    returnedAt: returned.changedAt.toISOString(), returnedBy: returned.actorName || returnManager?.fullName || null,
  };

  const version = 1;
  return {
    booking: booking._id, owner: booking.owner, center: center._id, preparedBy: manager._id, preparedByName: manager.fullName,
    issuedAt, issuedDay: bookingDate(issuedAt.getTime()), reference, verificationId, version, snapshot,
    contentDigest: contentDigest(version, snapshot),
  };
}

export function signatureMetadata(signature) {
  return signature ? { user: signature.user, name: signature.name, at: signature.at, version: signature.version, digest: signature.digest } : null;
}

export function presentDocument(document) {
  return {
    id: document.id, reference: document.reference, issuedAt: document.issuedAt, status: document.status, version: document.version,
    snapshot: document.snapshot, contentDigest: document.contentDigest, finalizedAt: document.finalizedAt, pdfDigest: document.pdfDigest,
    signatures: {
      manager: signatureMetadata(document.signatures.manager),
      client: signatureMetadata(document.signatures.client),
    },
  };
}

export function documentIntegrity(document) {
  if (contentDigest(document.version, document.snapshot) !== document.contentDigest) return 'mismatch';
  if (document.status !== 'signed') return 'pending';
  const pdf = document.finalPdf;
  return pdf && sha256(pdf) === document.pdfDigest ? 'verified' : 'mismatch';
}
