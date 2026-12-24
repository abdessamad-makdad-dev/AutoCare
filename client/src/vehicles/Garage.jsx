import { useEffect, useRef, useState } from 'react';
import { vehicleDisplayName } from '../../../shared/vehicles.mjs';
import { ArrowUpRight, CarFront, Pencil, Plus, Trash2 } from 'lucide-react';
import { Link, useLocation, useNavigate } from 'react-router';
import { apiRequest } from '../api.js';
import garageImage from '../assets/garage.jpg';
import { useApiResource } from '../useApiResource.js';
import { garagePath } from './resources.js';

const mileageFormatter = new Intl.NumberFormat('fr-FR');

function VehicleCard({ vehicle, onDelete }) {
  const { id, make, model, year, plate, mileage, vehicleType, fuelType, transmission, photoUrl } = vehicle;
  const name = vehicleDisplayName(make, model);
  const [failedPhoto, setFailedPhoto] = useState(null);

  return (
    <li className="vehicle-card">
      <div className="vehicle-thumbnail">
        {photoUrl && photoUrl !== failedPhoto ? (
          <img loading="lazy" src={photoUrl} alt="" onError={() => setFailedPhoto(photoUrl)} />
        ) : <CarFront size={33} aria-hidden="true" />}
      </div>
      <div className="vehicle-details">
        <h3>{name}</h3>
        <p>{[year, vehicleType, fuelType, transmission].filter(Boolean).join(' · ')}</p>
        <div className="vehicle-facts">
          <span className="vehicle-plate">{plate}</span>
          {mileage !== null && <span>{mileageFormatter.format(mileage)} km</span>}
          <Link to={`/services?vehicule=${encodeURIComponent(id)}`}>Réserver pour ce véhicule</Link>
        </div>
      </div>
      <div className="vehicle-actions">
        <Link to={`${garagePath}/${id}/modifier`} className="icon-action" aria-label={`Modifier ${name}`} title="Modifier">
          <Pencil size={19} aria-hidden="true" />
        </Link>
        <button type="button" className="icon-action delete-action" onClick={() => onDelete(vehicle)} aria-label={`Supprimer ${name}`} title="Supprimer">
          <Trash2 size={19} aria-hidden="true" />
        </button>
      </div>
    </li>
  );
}

function DeleteVehicleDialog({ vehicle, onCancel, onDeleted, onSessionExpired }) {
  const ref = useRef(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const dialog = ref.current;
    dialog.showModal();
    return () => dialog.close();
  }, []);

  async function confirm() {
    setPending(true);
    setError('');
    try {
      await apiRequest(`vehicles/${vehicle.id}`, { method: 'DELETE' });
      onDeleted(vehicle.id);
    } catch (failure) {
      if (failure.status === 404) onDeleted(vehicle.id);
      else if (failure.status === 401) onSessionExpired();
      else setError(failure.message);
    } finally {
      setPending(false);
    }
  }

  return (
    <dialog ref={ref} className="vehicle-dialog" aria-labelledby="delete-title" onCancel={(event) => {
      event.preventDefault();
      if (!pending) onCancel();
    }}>
      <span className="intro-icon delete-mark"><Trash2 size={23} aria-hidden="true" /></span>
      <h2 id="delete-title">Supprimer ce véhicule ?</h2>
      <p>{vehicleDisplayName(vehicle.make, vehicle.model)} ({vehicle.plate}) sera retiré de votre garage.</p>
      {error && <p className="message-error" role="alert">{error}</p>}
      <div className="vehicle-form-actions">
        <button className="button secondary" type="button" onClick={onCancel} disabled={pending} autoFocus>Annuler</button>
        <button className="button danger-button" type="button" onClick={confirm} disabled={pending}>
          {pending ? 'Suppression…' : 'Supprimer le véhicule'}
        </button>
      </div>
    </dialog>
  );
}

export function Garage({ onSessionExpired }) {
  const { data, error, reload } = useApiResource('vehicles', onSessionExpired);
  const { state } = useLocation();
  const navigate = useNavigate();
  const [selection, setSelection] = useState(null);
  const [deletedIds, setDeletedIds] = useState([]);
  const [notice, setNotice] = useState(state?.vehicleNotice ?? '');
  const vehicles = data?.vehicles.filter(({ id }) => !deletedIds.includes(id));

  useEffect(() => {
    if (state?.vehicleNotice) navigate(garagePath, { replace: true });
  }, [navigate, state]);

  function onDeleted(id) {
    setDeletedIds((ids) => [...ids, id]);
    setSelection(null);
    setNotice('Le véhicule a été supprimé.');
  }

  return (
    <div className="garage-page">
      <section className="garage-hero" aria-labelledby="garage-title">
        <img src={garageImage} alt="" />
        <div className="garage-hero-content">
          <h1 id="garage-title">Mes véhicules</h1>
          <p>Retrouvez et gérez les véhicules de votre garage AutoCare.</p>
        </div>
      </section>

      <section className="garage-inventory" aria-labelledby="inventory-title">
        <div className="inventory-header">
          <div>
            <h2 id="inventory-title">Votre garage</h2>
            {vehicles && <p>{vehicles.length} {vehicles.length === 1 ? 'véhicule enregistré' : 'véhicules enregistrés'}</p>}
          </div>
          <Link className="button primary" to={`${garagePath}/ajouter`}><Plus size={19} aria-hidden="true" /> Ajouter un véhicule</Link>
        </div>
        {notice && <p className="vehicle-notice" role="status">{notice}</p>}
        {error && <div className="garage-state">
          <p role="alert">{error.message}</p>
          <button className="button secondary" onClick={reload}>Réessayer</button>
        </div>}
        {!data && !error && <p className="garage-state" role="status">Chargement de vos véhicules…</p>}
        {vehicles?.length === 0 && (
          <div className="garage-empty">
            <span className="intro-icon"><CarFront size={26} aria-hidden="true" /></span>
            <h3>Votre garage est vide</h3>
            <p>Enregistrez votre premier véhicule pour retrouver sa fiche ici.</p>
            <Link to={`${garagePath}/ajouter`}>Ajouter mon premier véhicule <ArrowUpRight size={16} aria-hidden="true" /></Link>
          </div>
        )}
        {vehicles?.length > 0 && <ul className="vehicle-list">
          {vehicles.map((vehicle) => <VehicleCard key={vehicle.id} vehicle={vehicle} onDelete={setSelection} />)}
        </ul>}
      </section>
      {selection && <DeleteVehicleDialog vehicle={selection} onCancel={() => setSelection(null)} onDeleted={onDeleted} onSessionExpired={onSessionExpired} />}
    </div>
  );
}
