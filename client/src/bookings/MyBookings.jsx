import { ArrowLeft, ArrowRight, CalendarCheck } from 'lucide-react';
import { Link, useParams } from 'react-router';
import { useApiResource } from '../useApiResource.js';
import { CatalogState, formatPrice } from '../services/presentation.jsx';
import { BookingSummary, slotTime } from './BookingSummary.jsx';
import { BookingTimeline, bookingStatusLabel } from './BookingTimeline.jsx';
import { BookingDocumentPanel } from '../documents/DocumentDetails.jsx';

const pickupMessages = {
  completed: 'Le centre vous avertira dès que vous pourrez récupérer votre véhicule.',
  ready_for_pickup: 'Vous pouvez récupérer votre véhicule au centre indiqué ci-dessous.',
  vehicle_returned: 'La remise du véhicule a été enregistrée par le centre.',
};

export function BookingCards({ bookings, basePath }) {
  return (
    <ul className="booking-list">
      {bookings.map((booking) => (
        <li key={booking.id}>
          <Link to={`${basePath}/${booking.id}`}>
            <span className="booking-icon"><CalendarCheck size={21} aria-hidden="true" /></span>
            <div>
              <h2>{booking.serviceName} · {booking.packageName}</h2>
              <p>{new Date(booking.startsAt).toLocaleDateString('fr-FR', { timeZone: booking.timeZone, dateStyle: 'long' })} à {slotTime(booking.startsAt, booking.timeZone)}</p>
              <p>{booking.centerName} · {booking.vehicleName}</p>
            </div>
            <div className="booking-list-price"><span className="booking-badge">{bookingStatusLabel(booking.status)}</span><strong>{formatPrice(booking.priceMad)}</strong>{booking.demoPricing && <small>Prix de démonstration</small>}</div>
            <ArrowRight size={18} aria-hidden="true" />
          </Link>
        </li>
      ))}
    </ul>
  );
}

export function MyBookings({ onSessionExpired }) {
  const { data, error, reload } = useApiResource('bookings', onSessionExpired);
  return (
    <div className="booking-page">
      <h1>Mes réservations</h1>
      {!data && <CatalogState error={error} reload={reload} loading="Chargement de vos réservations…" />}
      {data?.bookings.length === 0 && <div className="catalog-state">
        <p role="status">Vous n’avez encore aucune réservation.</p>
        <Link to="/services" className="button primary">Voir les services</Link>
      </div>}
      {data?.bookings.length > 0 && <BookingCards bookings={data.bookings} basePath="/mes-reservations" />}
    </div>
  );
}

export function BookingConfirmation({ onSessionExpired }) {
  const { id } = useParams();
  const { data, error, reload } = useApiResource(`bookings/${encodeURIComponent(id)}`, onSessionExpired);
  const booking = data?.booking;
  const pickupMessage = pickupMessages[booking?.status];
  return (
    <div className="booking-page">
      <Link className="garage-return" to="/mes-reservations"><ArrowLeft size={17} aria-hidden="true" /> Retour à mes réservations</Link>
      {booking ? <section className="card booking-panel booking-confirmation" aria-labelledby="confirmation-title">
        <span className="intro-icon"><CalendarCheck size={27} aria-hidden="true" /></span>
        <h1 id="confirmation-title">
          {pickupMessage || booking.status === 'confirmed' ? bookingStatusLabel(booking.status) : 'Détail de la réservation'}
        </h1>
        <p className="booking-reference">Référence <strong>{booking.id.toUpperCase()}</strong></p>
        {pickupMessage && <p className="vehicle-notice">{pickupMessage}</p>}
        <BookingSummary booking={booking} />
        <BookingTimeline booking={booking} />
        {booking.status === 'vehicle_returned' && <BookingDocumentPanel bookingId={booking.id} role="client" onSessionExpired={onSessionExpired} />}
        <div className="booking-actions"><Link className="button primary" to="/mes-reservations">Voir mes réservations</Link></div>
      </section> : <>
        <h1>{error?.status === 404 ? 'Réservation introuvable' : 'Votre réservation'}</h1>
        <CatalogState error={error} reload={reload} loading="Chargement de la réservation…" />
      </>}
    </div>
  );
}
