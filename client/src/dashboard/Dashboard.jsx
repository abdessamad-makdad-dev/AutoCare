import { ArrowRight, Building2, CalendarCheck, CalendarDays, CarFront, CircleCheck, Clock, Handshake, KeyRound, Wrench } from 'lucide-react';
import { Link } from 'react-router';
import garageImage from '../assets/garage.jpg';
import { bookingStatusLabel } from '../bookings/BookingTimeline.jsx';
import { slotTime } from '../bookings/BookingSummary.jsx';
import { CatalogState } from '../services/presentation.jsx';
import { useApiResource } from '../useApiResource.js';
import './dashboard.css';

function Metric({ icon: Icon, label, value, caption }) {
  return (
    <div className="dashboard-metric">
      <span className="dashboard-mark"><Icon size={21} aria-hidden="true" /></span>
      <div><dt>{label}</dt><dd>{value.toLocaleString('fr-FR')}</dd><small>{caption}</small></div>
    </div>
  );
}

function appointmentDate(item) {
  return `${new Date(item.startsAt).toLocaleDateString('fr-FR', { dateStyle: 'medium', timeZone: item.timeZone })} · ${slotTime(item.startsAt, item.timeZone)}`;
}

function SectionTitle({ children, href, action }) {
  return <div className="dashboard-section-title"><h2>{children}</h2>{href && <Link to={href}>{action} <ArrowRight size={16} aria-hidden="true" /></Link>}</div>;
}

function SmallAppointments({ items, empty }) {
  if (!items.length) return <p className="dashboard-empty">{empty}</p>;
  return <ul className="dashboard-appointments">{items.map((item) => (
    <li key={item.id}><Link to={`/mes-reservations/${item.id}`}>
      <div><strong>{item.packageName}</strong><small>{item.vehicleName} · {appointmentDate(item)}</small></div>
      <span className="dashboard-status">{bookingStatusLabel(item.status)}</span>
    </Link></li>
  ))}</ul>;
}

function ClientOverview({ data, user }) {
  const { next, active, readyForPickup, recent } = data;
  return <>
    <section className="dashboard-hero" aria-label="Réserver une prestation">
      <img src={garageImage} alt="" />
      <div><h2>Réserver une prestation</h2><Link className="button primary" to="/services">Voir les services <ArrowRight size={18} aria-hidden="true" /></Link></div>
    </section>
    <dl className="dashboard-metrics dashboard-metrics-client">
      <Metric icon={CarFront} label="Véhicules" value={data.vehicles} caption="Dans votre garage" />
      <Metric icon={CalendarCheck} label="Réservations" value={data.reservations} caption="Toutes prestations" />
    </dl>
    <div className="dashboard-columns">
      {readyForPickup?.length > 0 && <section className="dashboard-panel dashboard-pickups">
        <SectionTitle>Véhicules à récupérer</SectionTitle>
        <SmallAppointments items={readyForPickup} />
      </section>}
      <section className="dashboard-panel">
        <SectionTitle href="/mes-reservations" action="Tous les rendez-vous">Prochain rendez-vous</SectionTitle>
        {next ? <div className="dashboard-next">
          <span className="dashboard-mark"><CalendarDays size={23} aria-hidden="true" /></span>
          <div><strong>{next.packageName}</strong><p>{appointmentDate(next)}</p><p>{next.centerName} · {next.vehicleName}</p>
            <Link to={`/mes-reservations/${next.id}`}>Voir le rendez-vous <ArrowRight size={16} aria-hidden="true" /></Link></div>
        </div> : <p className="dashboard-empty">Aucun rendez-vous à venir.</p>}
      </section>
      <section className="dashboard-panel">
        <SectionTitle href="/mes-vehicules" action="Ouvrir mon garage">Mon compte</SectionTitle>
        <dl className="dashboard-account"><div><dt>Nom complet</dt><dd>{user.fullName}</dd></div><div><dt>Adresse e-mail</dt><dd>{user.email}</dd></div></dl>
      </section>
      <section className="dashboard-panel"><SectionTitle>Prestations en cours</SectionTitle><SmallAppointments items={active} empty="Aucune prestation en cours." /></section>
      <section className="dashboard-panel"><SectionTitle>Historique récent</SectionTitle><SmallAppointments items={recent} empty="Aucune réservation dans l’historique." /></section>
    </div>
  </>;
}

function ManagerOverview({ data }) {
  const { counts, appointments, center, today } = data;
  return <>
    <section className="dashboard-center" aria-label="Centre de service">
      <span className="dashboard-mark"><Building2 size={27} aria-hidden="true" /></span>
      <div><h2>{center.name}</h2><p>{center.city} · {new Date(`${today}T12:00:00Z`).toLocaleDateString('fr-FR', { dateStyle: 'full', timeZone: 'UTC' })}</p></div>
      <Link className="button primary" to="/gestionnaire/reservations">Gérer les réservations <ArrowRight size={18} aria-hidden="true" /></Link>
    </section>
    <dl className="dashboard-metrics dashboard-metrics-manager">
      <Metric icon={CalendarDays} label="Réservations du jour" value={counts.todayCount} caption="Créneaux du jour" />
      <Metric icon={CarFront} label="Véhicules attendus" value={counts.expected} caption="Confirmés aujourd’hui" />
      <Metric icon={Wrench} label="Interventions en cours" value={counts.underway} caption="De la réception au contrôle" />
      <Metric icon={CircleCheck} label="Prestations terminées" value={counts.completed} caption="Depuis l’ouverture du centre" />
      <Metric icon={KeyRound} label="Véhicules à récupérer" value={counts.readyForPickup ?? 0} caption="Prêts au centre" />
      <Metric icon={Handshake} label="Véhicules restitués" value={counts.returned ?? 0} caption="Remis aux clients" />
    </dl>
    <section className="dashboard-panel">
      <SectionTitle href="/gestionnaire/reservations" action="Toutes les réservations">Rendez-vous récents</SectionTitle>
      {appointments.length ? <table className="dashboard-table">
        <thead><tr><th scope="col">Prestation</th><th scope="col">Véhicule</th><th scope="col">Rendez-vous</th><th scope="col">Statut</th></tr></thead>
        <tbody>{appointments.map((item) => <tr key={item.id}>
          <td><Link to={`/gestionnaire/reservations/${item.id}`}>{item.packageName}</Link><small>{item.serviceName}</small></td>
          <td><span>{item.vehicleName}</span><small>{item.vehiclePlate}</small></td>
          <td><Clock size={15} aria-hidden="true" /> {appointmentDate(item)}</td>
          <td><span className="dashboard-status">{bookingStatusLabel(item.status)}</span></td>
        </tr>)}</tbody>
      </table> : <p className="dashboard-empty">Aucun rendez-vous pour ce centre.</p>}
    </section>
  </>;
}

export function Dashboard({ user, onSignedOut, manager = false }) {
  const { data, error, reload } = useApiResource('dashboard', onSignedOut);
  return (
    <div className="dashboard-page">
      <div className="dashboard-heading">
        <div><h1>{manager ? 'Tableau du centre' : 'Tableau de bord'}</h1><p>Bienvenue, {user.fullName}.</p></div>
      </div>
      {!data ? <CatalogState error={error} reload={reload} loading="Chargement du tableau de bord…" /> : (
        manager ? <ManagerOverview data={data} /> : <ClientOverview data={data} user={user} />
      )}
    </div>
  );
}
