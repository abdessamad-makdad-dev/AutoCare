import { useState } from 'react';
import { ArrowLeft, ArrowRight, Building2 } from 'lucide-react';
import { Link, useParams } from 'react-router';
import { nextBookingStage } from '../../../shared/booking-status.mjs';
import { apiRequest } from '../api.js';
import { useApiResource } from '../useApiResource.js';
import { CatalogState } from '../services/presentation.jsx';
import { BookingSummary } from './BookingSummary.jsx';
import { BookingTimeline } from './BookingTimeline.jsx';
import { BookingCards } from './MyBookings.jsx';

const managerPath = '/gestionnaire/reservations';

export function ManagerBookings({ onSessionExpired }) {
  const { data, error, reload } = useApiResource('manager/bookings', onSessionExpired);
  return (
    <div className="booking-page">
      <div className="manager-heading">
        <h1>Réservations du centre</h1>
      </div>
      {data && <p className="booking-intro manager-center"><Building2 size={18} aria-hidden="true" /> {data.center.name} · {data.center.city}</p>}
      {data?.readOnly && <p className="vehicle-notice">Centre désactivé. Les réservations sont en lecture seule.</p>}
      {!data && <CatalogState error={error} reload={reload} loading="Chargement des réservations du centre…" />}
      {data?.bookings.length === 0 && <p className="catalog-state" role="status">Aucune réservation pour ce centre.</p>}
      {data?.bookings.length > 0 && <BookingCards bookings={data.bookings} basePath={managerPath} />}
    </div>
  );
}

function ManageBooking({ booking: initial, readOnly, onSessionExpired }) {
  const [booking, setBooking] = useState(initial);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const next = readOnly ? null : nextBookingStage(booking.status);

  async function advance() {
    if (pending || !next) return;
    setPending(true);
    setMessage('');
    setError('');
    const path = `manager/bookings/${booking.id}`;
    try {
      const result = await apiRequest(`${path}/status`, { method: 'PATCH', body: { status: next.status } });
      setBooking(result.booking);
      setMessage('Le statut a été mis à jour.');
    } catch (failure) {
      if (failure.status === 401) onSessionExpired();
      else {
        setError(failure.message);
        if (failure.status === 409) {
          try {
            const result = await apiRequest(path);
            setBooking(result.booking);
          } catch (refreshError) {
            if (refreshError.status === 401) onSessionExpired();
            else setError(refreshError.message);
          }
        }
      }
    } finally {
      setPending(false);
    }
  }

  return (
    <section className="card booking-panel" aria-labelledby="manager-booking-title">
      <h1 id="manager-booking-title">Détail de la réservation</h1>
      <p className="booking-reference">Référence <strong>{booking.id.toUpperCase()}</strong></p>
      <BookingSummary booking={booking} />
      <BookingTimeline booking={booking} showActors />
      {readOnly && <p className="vehicle-notice">Centre désactivé. Cette réservation est en lecture seule.</p>}
      {message && <p className="vehicle-notice" role="status">{message}</p>}
      {error && <p className="message-error" role="alert">{error}</p>}
      {next && <div className="booking-actions">
        <button className="button primary" type="button" disabled={pending} onClick={advance}>
          {pending ? 'Mise à jour…' : `Passer à l’étape « ${next.label} »`} <ArrowRight size={19} aria-hidden="true" />
        </button>
      </div>}
    </section>
  );
}

export function ManagerBookingDetails({ onSessionExpired }) {
  const { id } = useParams();
  const { data, error, reload } = useApiResource(`manager/bookings/${encodeURIComponent(id)}`, onSessionExpired);
  return (
    <div className="booking-page">
      <Link className="garage-return" to={managerPath}><ArrowLeft size={17} aria-hidden="true" /> Retour aux réservations du centre</Link>
      {data ? <ManageBooking booking={data.booking} readOnly={data.readOnly} key={data.booking.id} onSessionExpired={onSessionExpired} /> : <>
        <h1>{error?.status === 404 ? 'Réservation introuvable' : 'Détail de la réservation'}</h1>
        <CatalogState error={error} reload={reload} loading="Chargement de la réservation…" />
      </>}
    </div>
  );
}
