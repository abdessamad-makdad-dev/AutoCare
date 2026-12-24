import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, Building2 } from 'lucide-react';
import { Link, useParams } from 'react-router';
import { nextBookingStage } from '../../../shared/booking-status.mjs';
import { apiRequest } from '../api.js';
import { useApiResource } from '../useApiResource.js';
import { CatalogState } from '../services/presentation.jsx';
import { BookingSummary } from './BookingSummary.jsx';
import { BookingTimeline } from './BookingTimeline.jsx';
import { BookingCards } from './MyBookings.jsx';
import { BookingDocumentPanel } from '../documents/DocumentDetails.jsx';

const managerPath = '/gestionnaire/reservations';
const pickupActions = {
  ready_for_pickup: {
    label: 'Marquer le véhicule prêt à récupérer',
    title: 'Le véhicule est-il prêt à récupérer ?',
    description: 'Le client recevra une notification l’invitant à récupérer son véhicule au centre.',
    success: 'Le véhicule est prêt à récupérer. Le client sera averti dans AutoCare.',
  },
  vehicle_returned: {
    label: 'Confirmer la restitution du véhicule',
    title: 'Le véhicule a-t-il été remis au client ?',
    description: 'Confirmez après la remise effective du véhicule. La date et votre identité seront enregistrées dans l’historique.',
    success: 'La restitution du véhicule a été enregistrée.',
  },
};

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

function PickupDialog({ action, booking, pending, error, onCancel, onConfirm }) {
  const ref = useRef(null);
  useEffect(() => {
    const dialog = ref.current;
    dialog.showModal();
    return () => dialog.close();
  }, []);

  return (
    <dialog ref={ref} className="vehicle-dialog" aria-labelledby="pickup-dialog-title" aria-describedby="pickup-dialog-description"
      onCancel={(event) => { event.preventDefault(); if (!pending) onCancel(); }}>
      <h2 id="pickup-dialog-title">{action.title}</h2>
      <p><strong>{booking.vehicleName} · {booking.vehiclePlate}</strong></p>
      <p id="pickup-dialog-description">{action.description}</p>
      {error && <p className="message-error" role="alert">{error}</p>}
      <div className="booking-actions">
        <button className="button secondary" type="button" onClick={onCancel} disabled={pending} autoFocus>Annuler</button>
        <button className="button primary" type="button" onClick={onConfirm} disabled={pending}>
          {pending ? 'Enregistrement…' : action.label}
        </button>
      </div>
    </dialog>
  );
}

function ManageBooking({ initial, onSessionExpired }) {
  const [{ booking, readOnly, beforeBookingDay }, setCurrent] = useState(initial);
  const [confirming, setConfirming] = useState(false);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const next = readOnly || beforeBookingDay ? null : nextBookingStage(booking.status);
  const action = pickupActions[next?.status];

  function closeConfirmation() {
    setConfirming(false);
    setError('');
  }

  async function advance() {
    if (pending || !next) return;
    setPending(true);
    setMessage('');
    setError('');
    const path = `manager/bookings/${booking.id}`;
    try {
      const result = await apiRequest(`${path}/status`, { method: 'PATCH', body: { status: next.status } });
      setCurrent(result);
      setConfirming(false);
      setMessage(action?.success ?? 'Le statut a été mis à jour.');
    } catch (failure) {
      if (failure.status === 401) onSessionExpired();
      else {
        setError(failure.message);
        if (failure.status === 403 || failure.status === 409) {
          try {
            const result = await apiRequest(path);
            setCurrent(result);
            setConfirming(false);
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
      {!readOnly && beforeBookingDay && <p className="vehicle-notice">Le suivi pourra commencer le jour du rendez-vous, à l’heure du Maroc.</p>}
      {message && <p className="vehicle-notice" role="status">{message}</p>}
      {error && !confirming && <p className="message-error" role="alert">{error}</p>}
      {next && <div className="booking-actions">
        <button className="button primary" type="button" disabled={pending}
          onClick={action ? () => { setError(''); setConfirming(true); } : advance}>
          {pending ? 'Mise à jour…' : action?.label ?? `Passer à l’étape « ${next.label} »`} <ArrowRight size={19} aria-hidden="true" />
        </button>
      </div>}
      {confirming && action && <PickupDialog action={action} booking={booking} pending={pending} error={error}
        onCancel={closeConfirmation} onConfirm={advance} />}
      {booking.status === 'vehicle_returned' && <BookingDocumentPanel bookingId={booking.id} role="manager"
        readOnly={readOnly} onSessionExpired={onSessionExpired} />}
    </section>
  );
}

export function ManagerBookingDetails({ onSessionExpired }) {
  const { id } = useParams();
  const { data, error, reload } = useApiResource(`manager/bookings/${encodeURIComponent(id)}`, onSessionExpired);
  return (
    <div className="booking-page">
      <Link className="garage-return" to={managerPath}><ArrowLeft size={17} aria-hidden="true" /> Retour aux réservations du centre</Link>
      {data ? <ManageBooking initial={data} key={data.booking.id} onSessionExpired={onSessionExpired} /> : <>
        <h1>{error?.status === 404 ? 'Réservation introuvable' : 'Détail de la réservation'}</h1>
        <CatalogState error={error} reload={reload} loading="Chargement de la réservation…" />
      </>}
    </div>
  );
}
