import PDFDocument from 'pdfkit';
import QRCode from 'qrcode';
import { CenterIdentity } from '../models/center-identity.js';
import { bookingTimeZone } from '../bookings/availability.js';
import { sha256 } from './content.js';

const navy = '#172A50';
const blue = '#315DA0';
const muted = '#475B78';
const line = '#D5E0EF';
const pale = '#F2F6FC';
const left = 40;
const width = 515;
const date = new Intl.DateTimeFormat('fr-FR', { timeZone: bookingTimeZone, dateStyle: 'long', timeStyle: 'short' });
const amount = new Intl.NumberFormat('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const labels = { pending: 'En attente de signature', partial: 'Partiellement signé', signed: 'Signé par les deux parties' };
const disclaimer = 'Bon établi à partir des informations et validations enregistrées dans AutoCare. Ne constitue ni une facture fiscale ni une preuve de paiement.';

function formatDate(value) {
  return value ? date.format(new Date(value)) : 'Non enregistrée';
}

export async function documentAssets(snapshot) {
  const { center } = snapshot;
  if (!center.logoDigest && !center.stampDigest) return {};
  const identity = await CenterIdentity.findOne({ _id: center.identityId, center: center.id, version: center.identityVersion })
    .select('+logo.data +stamp.data');
  const images = {};
  for (const kind of ['logo', 'stamp']) {
    const expected = center[`${kind}Digest`];
    if (!expected) continue;
    const image = identity?.[kind]?.data;
    if (!image || sha256(image) !== expected) return null;
    images[kind] = image;
  }
  return images;
}

function write(doc, value, x, y, { size = 10, color = navy, bold = false, width: available = width, ...options } = {}) {
  doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(size).fillColor(color);
  doc.text(value, x, y, { width: available, lineGap: 2, ...options });
  return doc.y;
}

function divider(doc, label, y) {
  doc.moveTo(left, y).lineTo(left + width, y).strokeColor(line).lineWidth(0.75).stroke();
  return write(doc, label, left, y + 8, { bold: true, size: 11, color: blue }) + 4;
}

function demoMark(doc, y) {
  doc.roundedRect(311, y, 239, 20, 4).fill(blue);
  write(doc, 'DOCUMENT DE DÉMONSTRATION', 318, y + 4, { size: 10, bold: true, align: 'center', width: 225, color: '#FFFFFF' });
}

function cell(doc, label, value, x, y, size) {
  const next = write(doc, label, x, y, { width: size, color: muted, size: 8 });
  return write(doc, value, x, next + 2, { width: size, bold: true }) + 7;
}

function pair(doc, first, second, y) {
  const cellWidth = (width - 25) / 2;
  return Math.max(
    cell(doc, ...first, left, y, cellWidth),
    cell(doc, ...second, left + cellWidth + 25, y, cellWidth),
  );
}

function footer(doc, page) {
  doc.moveTo(left, 786).lineTo(left + width, 786).strokeColor(line).lineWidth(0.75).stroke();
  write(doc, disclaimer, left, 794, { width: 460, size: 8, color: muted, lineGap: 1 });
  write(doc, String(page), 525, 794, { width: 30, align: 'right', size: 8, color: muted });
}

function platformMark(doc) {
  doc.save().translate(491, 26).lineWidth(1).lineCap('round').lineJoin('round').strokeColor(muted)
    .path('M2 12V8L4 7L6 3H14L16 7L18 8V12H2M4 12V14M16 12V14M4 7H16M5 9.5H7M13 9.5H15')
    .stroke().restore();
  write(doc, 'AutoCare', 510, 27, { width: 45, align: 'right', color: muted, size: 9, bold: true });
}

function signatureBox(doc, title, signature, x, y, boxWidth, stamp) {
  doc.roundedRect(x, y, boxWidth, 100, 7).fillAndStroke(pale, line);
  write(doc, title, x + 10, y + 8, { bold: true, size: 9, width: boxWidth - 20 });
  if (!signature) {
    write(doc, 'Signature non recueillie', x + 10, y + 40, { size: 9, color: muted, width: boxWidth - 20 });
    return;
  }
  const area = stamp ? boxWidth - 78 : boxWidth - 20;
  doc.strokeColor(blue).lineWidth(1.35).lineCap('round').lineJoin('round');
  for (const stroke of signature.strokes) {
    stroke.forEach(([px, py], index) => {
      const draw = index ? 'lineTo' : 'moveTo';
      doc[draw](x + 10 + px * area, y + 24 + py * 32);
    });
    doc.stroke();
  }
  if (stamp) doc.image(stamp, x + boxWidth - 61, y + 19, { fit: [50, 42], align: 'center', valign: 'center' });
  const nameEnd = write(doc, signature.name, x + 10, y + 61, { size: 8.5, bold: true, width: boxWidth - 20 });
  write(doc, `${formatDate(signature.at)} · Version ${signature.version}`, x + 10, nameEnd + 1, { size: 8, color: muted, width: boxWidth - 20 });
}

function verification(doc, document, y) {
  const url = document.snapshot.verificationUrl;
  const { modules } = QRCode.create(url, { errorCorrectionLevel: 'M' });
  const size = 85;
  const moduleSize = size / (modules.size + 8);
  doc.rect(left, y, size, size).fill('#FFFFFF');
  for (let row = 0; row < modules.size; row++) {
    for (let column = 0; column < modules.size; column++) {
      if (modules.get(row, column)) doc.rect(left + (column + 4) * moduleSize, y + (row + 4) * moduleSize, moduleSize, moduleSize);
    }
  }
  doc.fill(navy).link(left, y, size, size, url);
  const x = left + size + 14;
  const available = width - size - 14;
  write(doc, 'Vérifier la référence et la version', x, y + 5, { size: 10, color: blue, bold: true, width: available, link: url, underline: true });
  write(doc, `Empreinte du contenu v${document.version} · SHA-256`, x, y + 23, { size: 8, color: muted, width: available });
  write(doc, document.contentDigest, x, y + 36, { size: 8, width: available });
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(new URL(url).hostname);
  write(doc, [
    'Le QR donne accès au contrôle technique de la version émise. Il ne certifie pas juridiquement le document.',
    local && 'Environnement local. Vérification accessible uniquement dans cette instance de démonstration.',
  ].filter(Boolean).join(' '), x, y + 50, { width: available, size: 8, color: muted });
}

export async function renderDocumentPdf(document, images) {
  const s = document.snapshot;
  const doc = new PDFDocument({
    size: 'A4', margin: 0, compress: false,
    info: { Title: 'Bon de prestation et de restitution', Author: s.center.name, CreationDate: new Date(document.finalizedAt || document.issuedAt) },
  });
  doc.rect(0, 0, doc.page.width, 7).fill(blue);
  platformMark(doc);
  if (images.logo) doc.image(images.logo, left, 27, { fit: [72, 35], valign: 'center' });
  const nameX = images.logo ? left + 84 : left;
  const issuerEnd = write(doc, s.center.name, nameX, 30, { width: 420 - nameX, size: 13, bold: true });
  const titleY = Math.max(74, issuerEnd + 10);
  write(doc, 'Bon de prestation et de restitution', left, titleY, { bold: true, size: 24 });
  const stateY = write(doc, `${s.reference}  ·  Émis le ${formatDate(document.issuedAt)}`, left, titleY + 35, { color: muted }) + 8;
  doc.roundedRect(left, stateY, width, 24, 5).fill(pale);
  write(doc, labels[document.status], left + 9, stateY + 7, { size: 9, bold: true, width: 250 });
  if (s.demo) demoMark(doc, stateY + 2);

  let y = divider(doc, 'Établissement émetteur', stateY + 35);
  const contact = [s.center.email, s.center.phone, s.center.professional && `${s.center.professional.type} ${s.center.professional.value}`].filter(Boolean);
  y = write(doc, [s.center.address, s.center.city].join(' · '), left, y);
  if (contact.length) y = write(doc, contact.join('  ·  '), left, y + 3, { color: muted, size: 9 });
  y = divider(doc, 'Client et véhicule', y + 12);
  y = pair(doc, ['Client', s.clientName], ['Véhicule et immatriculation', `${s.vehicleName} · ${s.vehiclePlate}`], y);
  y = write(doc, `Réservation ${s.bookingId.toUpperCase()}`, left, y, { size: 8, color: muted });
  y = divider(doc, 'Détail de la prestation', y + 12);
  y = pair(doc, ['Service et formule', `${s.serviceName} · ${s.packageName}`], ['Rendez-vous', formatDate(s.startsAt)], y);
  y = pair(doc, [s.demoPricing ? 'Montant prévu · prix de démonstration' : 'Montant prévu', `${amount.format(s.priceMad)} MAD`],
    ['Modalité de règlement', 'Paiement prévu sur place'], y);
  if (s.completedAt) y = write(doc, `Prestation terminée le ${formatDate(s.completedAt)}`, left, y, { color: muted, size: 9 });
  y = divider(doc, 'Restitution', y + 12);
  y = pair(doc, ['Véhicule restitué', formatDate(s.returnedAt)], ['Remise confirmée par', s.returnedBy ?? 'Gestionnaire non renseigné'], y);
  const history = document.finalizedAt ? ` · PDF finalisé le ${formatDate(document.finalizedAt)}` : '';
  y = write(doc, `Version ${document.version} émise le ${formatDate(document.issuedAt)}${history}`, left, y, { color: muted, size: 8 });

  let page = 1;
  if (y > 530) {
    footer(doc, page++);
    doc.addPage();
    doc.rect(0, 0, doc.page.width, 7).fill(blue);
    y = write(doc, `${s.reference} · ${labels[document.status]}`, left, 34, { bold: true, size: 14 });
    if (s.demo) {
      demoMark(doc, y + 5);
      y += 25;
    }
  }
  y = divider(doc, 'Signatures et cachet', y + 12);
  const boxWidth = (width - 12) / 2;
  signatureBox(doc, 'Gestionnaire', document.signatures.manager, left, y, boxWidth, images.stamp);
  signatureBox(doc, 'Client', document.signatures.client, left + boxWidth + 12, y, boxWidth);
  if (s.center.stampDigest) {
    const stampLabel = document.signatures.manager ? 'Cachet du centre' : 'Cachet du centre prévu après la validation du gestionnaire';
    write(doc, `${stampLabel} · identité v${s.center.identityVersion}`, left, y + 105, { size: 8, color: muted });
  }
  verification(doc, document, y + 126);
  footer(doc, page);
  doc.end();
  const chunks = [];
  for await (const chunk of doc) chunks.push(chunk);
  return Buffer.concat(chunks);
}
