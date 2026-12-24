import { useState } from 'react';
import { vehicleDisplayName } from '../../../shared/vehicles.mjs';
import { ArrowLeft, ArrowRight, Check, MapPin } from 'lucide-react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { apiRequest } from '../api.js';
import { useApiResource } from '../useApiResource.js';
import { CatalogState } from '../services/presentation.jsx';
import { BookingSummary, centerLocation, slotTime } from './BookingSummary.jsx';
import './booking.css';

function CenterStep({ centers, vehicles, centerId, vehicleId, selectCenter, selectVehicle, advance }) {
  return (
    <>
      <h2>Choisir un véhicule et un centre</h2>
      {vehicles.length === 0 ? (
        <div className="catalog-state">
          <p>Ajoutez un véhicule à votre garage pour réserver.</p>
          <Link className="button primary" to="/mes-vehicules/ajouter">Ajouter un véhicule</Link>
        </div>
      ) : <div className="field booking-vehicle">
        <label htmlFor="booking-vehicle">Véhicule</label>
        <select id="booking-vehicle" value={vehicleId} onChange={({ target }) => selectVehicle(target.value)}>
          <option value="">Choisir dans mon garage</option>
          {vehicles.map(({ id, make, model, plate }) => <option key={id} value={id}>{vehicleDisplayName(make, model)} · {plate}</option>)}
        </select>
      </div>}

      <fieldset className="booking-options">
        <legend>Centres proposant cette prestation</legend>
        {!centers.length && <p className="catalog-state" role="status">Aucun centre ne propose cette prestation pour le moment.</p>}
        {centers.map(({ id, name, city, address, demo }) => (
          <label className="booking-center" key={id}>
            <span className="booking-icon"><MapPin size={20} aria-hidden="true" /></span>
            <span><strong>{name}</strong><small>{centerLocation(address, city)}</small>{demo && <small>Centre de démonstration</small>}</span>
            <input type="radio" name="booking-center" value={id} checked={centerId === id} onChange={() => selectCenter(id)} />
          </label>
        ))}
      </fieldset>
      <div className="booking-actions">
        <button className="button primary" disabled={!centerId || !vehicleId} onClick={advance}>Choisir un créneau <ArrowRight size={18} aria-hidden="true" /></button>
      </div>
    </>
  );
}

function DateStep({ centerId, dateRange, query, date, setDate, onSessionExpired, back, advance }) {
  const [choice, setChoice] = useState('');
  const { data, error, reload } = useApiResource(`service-centers/${centerId}/availability?${query}&date=${encodeURIComponent(date)}`, onSessionExpired);
  const slot = data?.slots.find(({ startsAt }) => startsAt === choice);
  const { min, max } = dateRange;

  return (
    <>
      <h2>Choisir une date et un créneau</h2>
      <div className="field booking-date">
        <label htmlFor="booking-date">Date du rendez-vous</label>
        <input id="booking-date" type="date" min={min} max={max} value={date} onChange={({ target }) => {
          if (target.value && target.value >= min && target.value <= max) {
            setDate(target.value);
            setChoice('');
          }
        }} />
      </div>
      {!data && <CatalogState error={error} reload={reload} loading="Chargement des disponibilités…" />}
      {data && <fieldset className="booking-options">
        <legend>Créneaux disponibles · heure du Maroc</legend>
        {data.slots.length === 0 && <p className="catalog-state" role="status">Aucun créneau disponible à cette date. Choisissez un autre jour.</p>}
        <div className="booking-slots">{data.slots.map(({ startsAt }) => (
          <label key={startsAt}>
            <input name="booking-slot" type="radio" checked={choice === startsAt} onChange={() => setChoice(startsAt)} />
            {slotTime(startsAt, data.timeZone)}
          </label>
        ))}</div>
      </fieldset>}
      <div className="booking-actions">
        <button className="button secondary" onClick={back}>Retour aux centres</button>
        <button className="button primary" disabled={!slot} onClick={() => advance(slot, data)}>Vérifier le récapitulatif <ArrowRight size={18} aria-hidden="true" /></button>
      </div>
    </>
  );
}

function Flow({ service, formula, centers, dateRange, vehicles, preferredVehicleId, query, onSessionExpired }) {
  const navigate = useNavigate();
  const [step, setStep] = useState(0);
  const [vehicleId, setVehicleId] = useState(() => vehicles.find(({ id }) => id === preferredVehicleId)?.id ?? (vehicles.length === 1 ? vehicles[0].id : ''));
  const [centerId, setCenterId] = useState('');
  const [date, setDate] = useState(dateRange.min);
  const [selection, setSelection] = useState(null);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState('');
  const center = centers.find(({ id }) => id === centerId);
  const vehicle = vehicles.find(({ id }) => id === vehicleId);

  function move(to) {
    setMessage('');
    setStep(to);
  }

  async function confirm() {
    if (pending) return;
    setPending(true);
    setMessage('');
    try {
      const { booking } = await apiRequest('bookings', { method: 'POST', body: {
        vehicleId, centerId, serviceId: service.id, packageId: formula.id, startsAt: selection.startsAt,
        requestId: selection.requestId, expectedPriceMad: selection.priceMad,
      } });
      navigate(`/mes-reservations/${booking.id}`, { replace: true });
    } catch (error) {
      if (error.status === 401) onSessionExpired();
      else {
        setMessage(error.message);
        if (error.status === 409) setStep(1);
      }
    } finally {
      setPending(false);
    }
  }

  const steps = ['Centre', 'Créneau', 'Récapitulatif'];
  const summary = step === 2 && {
    ...selection, vehicleName: vehicleDisplayName(vehicle.make, vehicle.model), vehiclePlate: vehicle.plate,
    serviceName: service.name, packageName: formula.name, centerName: center.name, centerAddress: center.address, centerCity: center.city, demoCenter: center.demo,
  };

  return (
    <>
      <ol className="booking-steps" aria-label="Étapes de réservation">
        {steps.map((label, index) => <li key={label} aria-current={step === index ? 'step' : undefined}><span>{index + 1}</span>{label}</li>)}
      </ol>
      <section className="card booking-panel">
        {message && <p className="message-error booking-message" role="alert">{message}</p>}
        {step === 0 && <CenterStep centers={centers} vehicles={vehicles} vehicleId={vehicleId} centerId={centerId}
          selectCenter={setCenterId} selectVehicle={setVehicleId} advance={() => move(1)} />}
        {step === 1 && <DateStep centerId={centerId} date={date} dateRange={dateRange} query={query} setDate={setDate}
          onSessionExpired={onSessionExpired} back={() => move(0)} advance={(slot, offer) => {
            const { priceMad, durationMinutes, demoPricing, timeZone } = offer;
            setSelection({ ...slot, priceMad, durationMinutes, demoPricing, timeZone, requestId: crypto.randomUUID() });
            move(2);
          }} />}
        {step === 2 && <>
          <h2>Récapitulatif de la réservation</h2>
          <BookingSummary booking={summary} />
          <div className="booking-actions">
            <button className="button secondary" disabled={pending} onClick={() => move(1)}>Changer le créneau</button>
            <button className="button primary" disabled={pending} onClick={confirm}><Check size={19} aria-hidden="true" /> {pending ? 'Confirmation en cours…' : 'Confirmer la réservation'}</button>
          </div>
        </>}
      </section>
    </>
  );
}

export function BookingFlow({ onSessionExpired }) {
  const { serviceId, packageId } = useParams();
  const [params] = useSearchParams();
  const preferredVehicleId = params.get('vehicule');
  const query = new URLSearchParams({ serviceId, packageId }).toString();
  const service = useApiResource(`services/${encodeURIComponent(serviceId)}`, onSessionExpired);
  const centers = useApiResource(`service-centers?${query}`, onSessionExpired);
  const vehicles = useApiResource('vehicles', onSessionExpired);
  const resources = [service, centers, vehicles];
  const problem = resources.find(({ error }) => error);
  const formula = service.data?.service.packages.find(({ id }) => id === packageId);
  const back = preferredVehicleId ? `?vehicule=${encodeURIComponent(preferredVehicleId)}` : '';

  return (
    <div className="booking-page">
      <Link className="garage-return" to={`/services/${encodeURIComponent(serviceId)}${back}`}><ArrowLeft size={17} aria-hidden="true" /> Retour à la prestation</Link>
      <h1>Réserver une prestation</h1>
      {formula && <p className="booking-intro">{service.data.service.name} · {formula.name}</p>}
      {resources.every(({ data }) => data) && formula ? <Flow key={query} service={service.data.service} formula={formula} preferredVehicleId={preferredVehicleId}
        {...centers.data} vehicles={vehicles.data.vehicles} query={query} onSessionExpired={onSessionExpired} /> : (
        <CatalogState error={problem?.error} reload={problem?.reload} loading="Chargement de la réservation…" />
      )}
    </div>
  );
}
