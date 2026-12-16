import { useEffect, useState } from 'react';
import { ArrowLeft, Camera, Check, X } from 'lucide-react';
import { Link, useNavigate, useParams } from 'react-router';
import { fuelTypes, maximumMileage, maximumPhotoBytes, maximumVehicleYear, minimumVehicleYear, photoTypes, transmissions, vehicleTypes } from '../../../shared/vehicles.mjs';
import { apiRequest } from '../api.js';
import { Field } from '../auth/components.jsx';
import { useApiResource } from '../useApiResource.js';
import { garagePath } from './resources.js';

function PhotoField({ photo, currentUrl, onChange, error, onError }) {
  const [preview, setPreview] = useState(null);

  useEffect(() => {
    if (!photo) return;
    const url = URL.createObjectURL(photo);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [photo]);

  const imageUrl = photo ? preview : photo === null ? null : currentUrl;

  function pick(event) {
    const file = event.target.files[0];
    event.target.value = '';
    if (!file) return;
    if (!photoTypes.includes(file.type) || file.size > maximumPhotoBytes) {
      onError('Choisissez une photo JPEG, PNG ou WebP de 1 Mo maximum.');
      return;
    }
    onChange(file);
  }

  return (
    <div className="photo-field">
      <label className="photo-picker" htmlFor="vehicle-photo">
        {imageUrl ? <img src={imageUrl} alt="Aperçu du véhicule" /> : <span className="intro-icon"><Camera size={24} aria-hidden="true" /></span>}
        <span><strong>{imageUrl ? 'Changer la photo' : 'Choisir une photo'}</strong><small id="photo-hint">Facultatif · JPEG, PNG ou WebP · 1 Mo maximum</small></span>
      </label>
      <input className="visually-hidden" id="vehicle-photo" name="photo" type="file" accept={photoTypes.join(',')} onChange={pick} aria-invalid={Boolean(error)} aria-describedby={error ? 'photo-error' : 'photo-hint'} />
      {imageUrl && <button className="remove-photo" type="button" onClick={() => onChange(null)}><X size={16} aria-hidden="true" /> Retirer la photo</button>}
      {error && <span className="field-error" id="photo-error" role="alert">{error}</span>}
    </div>
  );
}

function SelectField({ name, label, options, value, error }) {
  return (
    <div className="field">
      <label htmlFor={name}>{label}</label>
      <select id={name} name={name} defaultValue={value ?? ''} aria-invalid={Boolean(error)} aria-describedby={error ? `${name}-error` : undefined}>
        <option value="">Non renseigné</option>
        {options.map((option) => <option key={option}>{option}</option>)}
      </select>
      {error && <span className="field-error" id={`${name}-error`}>{error}</span>}
    </div>
  );
}

function VehicleForm({ vehicle, onSessionExpired }) {
  const navigate = useNavigate();
  const [photo, setPhoto] = useState(undefined);
  const [fields, setFields] = useState({});
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);

  function clearFieldError(name) {
    if (!fields[name]) return;
    const remaining = { ...fields, [name]: undefined };
    setFields(remaining);
    if (!Object.values(remaining).some(Boolean)) setError('');
  }

  function selectPhoto(file) {
    setPhoto(file);
    clearFieldError('photo');
  }

  async function save(event) {
    event.preventDefault();
    if (pending) return;
    const form = event.currentTarget;
    const data = new FormData(form);
    data.delete('photo');
    const body = Object.fromEntries(data);
    body.make = body.make.trim();
    body.model = body.model.trim();
    body.plate = body.plate.trim();
    body.year = Number(body.year);
    body.mileage = body.mileage === '' ? null : Number(body.mileage);
    for (const name of ['vehicleType', 'fuelType', 'transmission']) body[name] ||= null;

    if (vehicle) {
      for (const name of Object.keys(body)) {
        if (body[name] === vehicle[name]) delete body[name];
      }
    }

    setPending(true);
    setError('');
    setFields({});
    try {
      if (photo !== undefined) {
        body.photo = photo && await new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(reader.result);
          reader.onerror = () => reject(new Error('Impossible de lire la photo sélectionnée.'));
          reader.readAsDataURL(photo);
        });
      }
      if (!Object.keys(body).length) return navigate(garagePath);

      const path = vehicle ? `vehicles/${vehicle.id}` : 'vehicles';
      await apiRequest(path, { method: vehicle ? 'PATCH' : 'POST', body });
      navigate(garagePath, { state: { vehicleNotice: vehicle ? 'Les modifications ont été enregistrées.' : 'Le véhicule a été ajouté à votre garage.' } });
    } catch (failure) {
      if (failure.status === 401) return onSessionExpired();
      setError(failure.message);
      setFields(failure.fields ?? {});
      const firstField = Object.keys(failure.fields ?? {})[0];
      if (firstField) requestAnimationFrame(() => form.elements.namedItem(firstField)?.focus());
    } finally {
      setPending(false);
    }
  }

  return (
    <form onSubmit={save} className="vehicle-form" aria-busy={pending}>
      <fieldset disabled={pending} className="vehicle-fields" onChange={(event) => {
        const { name } = event.target;
        if (name !== 'photo') clearFieldError(name);
      }}>
        <PhotoField photo={photo} currentUrl={vehicle?.photoUrl} onChange={selectPhoto} error={fields.photo} onError={(message) => setFields((current) => ({ ...current, photo: message }))} />
        <Field name="make" label="Marque" placeholder="Ex. Toyota" maxLength={60} defaultValue={vehicle?.make} error={fields.make} />
        <Field name="model" label="Modèle" placeholder="Ex. Corolla" maxLength={80} defaultValue={vehicle?.model} error={fields.model} />
        <Field name="year" label="Année" type="number" min={minimumVehicleYear} max={maximumVehicleYear()} step={1} placeholder="Ex. 2022" defaultValue={vehicle?.year} error={fields.year} />
        <SelectField name="vehicleType" label="Type de véhicule" options={vehicleTypes} value={vehicle?.vehicleType} error={fields.vehicleType} />
        <Field name="plate" label="Immatriculation" placeholder="Ex. AB-123-CD" minLength={2} maxLength={24} defaultValue={vehicle?.plate} error={fields.plate} />
        <SelectField name="fuelType" label="Énergie" options={fuelTypes} value={vehicle?.fuelType} error={fields.fuelType} />
        <SelectField name="transmission" label="Transmission" options={transmissions} value={vehicle?.transmission} error={fields.transmission} />
        <Field name="mileage" label="Kilométrage (km)" type="number" min={0} max={maximumMileage} step={1} placeholder="Facultatif" required={false} defaultValue={vehicle?.mileage ?? ''} error={fields.mileage} />
      </fieldset>
      {error && <p className="message-error" role="alert">{error}</p>}
      <div className="vehicle-form-actions">
        <Link to={garagePath} className="button secondary">Annuler</Link>
        <button type="submit" className="button primary" disabled={pending}>
          <Check size={19} aria-hidden="true" /> {pending ? 'Enregistrement…' : vehicle ? 'Enregistrer les modifications' : 'Enregistrer le véhicule'}
        </button>
      </div>
    </form>
  );
}

function EditorLayout({ title, children }) {
  return (
    <div className="vehicle-editor">
      <Link to={garagePath} className="garage-return"><ArrowLeft size={17} aria-hidden="true" /> Retour à mes véhicules</Link>
      <section className="card vehicle-editor-card" aria-labelledby="editor-title">
        <h1 id="editor-title">{title}</h1>
        {children}
      </section>
    </div>
  );
}

export function AddVehicle({ onSessionExpired }) {
  return (
    <EditorLayout title="Ajouter un véhicule">
      <VehicleForm onSessionExpired={onSessionExpired} />
    </EditorLayout>
  );
}

function LoadVehicleEditor({ id, onSessionExpired }) {
  const { data, error, reload } = useApiResource(`vehicles/${encodeURIComponent(id)}`, onSessionExpired);
  return (
    <EditorLayout title="Modifier le véhicule">
      {error && <div className="garage-state">
        <p role="alert">{error.message}</p>
        {error.status !== 404 && <button className="button secondary" onClick={reload}>Réessayer</button>}
      </div>}
      {!data && !error && <p className="garage-state" role="status">Chargement du véhicule…</p>}
      {data && <VehicleForm vehicle={data.vehicle} onSessionExpired={onSessionExpired} />}
    </EditorLayout>
  );
}

export function EditVehicle({ onSessionExpired }) {
  const { id } = useParams();
  return <LoadVehicleEditor key={id} id={id} onSessionExpired={onSessionExpired} />;
}
