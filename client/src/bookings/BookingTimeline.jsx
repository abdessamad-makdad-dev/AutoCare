import { CarFront, Check, Clock, Handshake, KeyRound, ShieldCheck, Wrench } from 'lucide-react';
import { bookingStages } from '../../../shared/booking-status.mjs';

const icons = {
  confirmed: Check,
  vehicle_received: CarFront,
  in_progress: Wrench,
  quality_check: ShieldCheck,
  completed: Check,
  ready_for_pickup: KeyRound,
  vehicle_returned: Handshake,
};

export function bookingStatusLabel(status) {
  return bookingStages.find((stage) => stage.status === status)?.label ?? 'Statut indisponible';
}

function actorLabel(event, showActors) {
  if (!showActors) return event.actorRole === 'client' ? 'Client' : 'Équipe du centre';
  const role = event.actorRole === 'client' ? 'Client' : 'Gestionnaire';
  return `${role} · ${event.actorName || event.actorId}`;
}

export function BookingTimeline({ booking, showActors = false }) {
  const timestamp = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'medium', timeStyle: 'short', timeZone: booking.timeZone });
  const currentIndex = bookingStages.findIndex(({ status }) => status === booking.status);

  return (
    <section className="booking-tracking" aria-labelledby="tracking-title">
      <h2 id="tracking-title">Suivi de la prestation</h2>
      <ol className="booking-timeline">
        {bookingStages.map(({ status, label }, index) => {
          const event = booking.statusHistory.find((item) => item.status === status);
          const reached = index <= currentIndex;
          const current = index === currentIndex;
          const Icon = reached ? icons[status] : Clock;
          return (
            <li key={status} className={reached ? 'stage-reached' : undefined} aria-current={current ? 'step' : undefined}>
              <span className="stage-icon"><Icon size={18} aria-hidden="true" /></span>
              <div>
                <strong>{label}</strong>
                {event ? <>
                  <time dateTime={event.changedAt}>{timestamp.format(new Date(event.changedAt))}</time>
                  <small>{actorLabel(event, showActors)}</small>
                </> : <small>{reached ? 'Date non enregistrée' : 'À venir'}</small>}
              </div>
              {current && <span className="booking-badge">Étape actuelle</span>}
            </li>
          );
        })}
      </ol>
    </section>
  );
}
