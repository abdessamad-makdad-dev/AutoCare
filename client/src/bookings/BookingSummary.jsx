import { CalendarDays, CarFront, MapPin, Wallet, Wrench } from 'lucide-react';
import { formatPrice, ServiceDuration } from '../services/presentation.jsx';

export function slotTime(value, timeZone) {
  return new Intl.DateTimeFormat('fr-MA', { timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(value));
}

function slotDate(value, timeZone) {
  return new Intl.DateTimeFormat('fr-FR', { timeZone, dateStyle: 'full' }).format(new Date(value));
}

export function centerLocation(address, city) {
  return address.endsWith(city) ? address : `${address} · ${city}`;
}

export function BookingSummary({ booking }) {
  const { vehicleName, vehiclePlate, serviceName, packageName, centerName, centerAddress, centerCity, startsAt, endsAt,
    timeZone, priceMad, durationMinutes, demoPricing, demoCenter } = booking;
  const rows = [
    { label: 'Véhicule', icon: CarFront, value: vehicleName, caption: vehiclePlate },
    { label: 'Prestation', icon: Wrench, value: packageName, caption: serviceName },
    { label: 'Centre', icon: MapPin, value: centerName, caption: `${centerLocation(centerAddress, centerCity)}${demoCenter ? ' · Centre de démonstration' : ''}` },
    { label: 'Date et créneau', icon: CalendarDays, value: slotDate(startsAt, timeZone), caption: `${slotTime(startsAt, timeZone)} – ${slotTime(endsAt, timeZone)} · Heure du Maroc` },
    { label: 'Règlement', icon: Wallet, value: 'Paiement sur place' },
  ];

  return (
    <>
      <dl className="booking-summary-list">
        {rows.map(({ label, icon: Icon, value, caption }) => (
          <div key={label}>
            <Icon size={20} aria-hidden="true" />
            <dt>{label}</dt>
            <dd><strong>{value}</strong>{caption && <small>{caption}</small>}</dd>
          </div>
        ))}
      </dl>
      <div className="booking-total">
        <div><span>Montant à régler sur place</span><ServiceDuration minutes={durationMinutes} /></div>
        <div><strong>{formatPrice(priceMad)}</strong>{demoPricing && <small>Prix de démonstration</small>}</div>
      </div>
    </>
  );
}
