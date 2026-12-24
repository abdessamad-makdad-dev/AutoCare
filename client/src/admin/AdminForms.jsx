import { Field } from '../auth/components.jsx';
import { serviceCategories } from '../../../shared/services.mjs';

const days = [[1, 'Lundi'], [2, 'Mardi'], [3, 'Mercredi'], [4, 'Jeudi'], [5, 'Vendredi'], [6, 'Samedi'], [0, 'Dimanche']];
const quarterHours = Array.from({ length: 97 }, (_, index) => index * 15);

function timeLabel(minutes) {
  return [Math.floor(minutes / 60), minutes % 60].map((value) => String(value).padStart(2, '0')).join(':');
}

export function centerPayload(values, creating) {
  const availability = [];
  for (const [day] of days) {
    const opensAt = values.get(`open-${day}`);
    const closesAt = values.get(`close-${day}`);
    if (opensAt === '' && closesAt === '') continue;
    availability.push({ day, opensAt: opensAt === '' ? null : Number(opensAt), closesAt: closesAt === '' ? null : Number(closesAt) });
  }
  return {
    ...(creating && { slug: values.get('slug') }),
    name: values.get('name'), city: values.get('city'), address: values.get('address'), capacity: Number(values.get('capacity')),
    categories: values.getAll('categories'), availability,
  };
}

export function CenterFields({ center, errors }) {
  return (
    <>
      <Field name="name" label="Nom du centre" minLength={2} maxLength={120} defaultValue={center?.name} error={errors.name} />
      {!center && <Field name="slug" label="Identifiant du centre" pattern="[a-z0-9]+(-[a-z0-9]+)*" maxLength={80}
        hint="Identifiant permanent, par exemple casablanca-nord." error={errors.slug} />}
      <div className="admin-form-grid">
        <Field name="city" label="Ville" minLength={2} maxLength={100} defaultValue={center?.city} error={errors.city} />
        <Field name="capacity" label="Nombre de postes" type="number" min={1} max={20} defaultValue={center?.capacity ?? 1} error={errors.capacity} />
      </div>
      <Field name="address" label="Adresse" minLength={2} maxLength={200} defaultValue={center?.address} error={errors.address} />
      <fieldset className="admin-fieldset">
        <legend>Prestations proposées</legend>
        <div className="admin-checks">{serviceCategories.map(({ id, label }) => (
          <label key={id}><input type="checkbox" name="categories" value={id} defaultChecked={center?.categories.includes(id)} /> {label}</label>
        ))}</div>
        {errors.categories && <p className="field-error">{errors.categories}</p>}
      </fieldset>
      <fieldset className="admin-fieldset" aria-describedby="availability-hint">
        <legend>Horaires d’ouverture</legend>
        <p id="availability-hint" className="hint">Les horaires sont en heure locale. Laissez les deux valeurs vides pour les jours fermés.</p>
        {days.map(([day, label]) => {
          const hours = center?.availability.find((opening) => opening.day === day);
          return (
            <div className="admin-hours" key={day}>
              <span>{label}</span>
              <select name={`open-${day}`} aria-label={`Ouverture le ${label.toLowerCase()}`} defaultValue={hours?.opensAt ?? ''}>
                <option value="">Fermé</option>
                {quarterHours.slice(0, -1).map((time) => <option key={time} value={time}>{timeLabel(time)}</option>)}
              </select>
              <select name={`close-${day}`} aria-label={`Fermeture le ${label.toLowerCase()}`} defaultValue={hours?.closesAt ?? ''}>
                <option value="">Fermé</option>
                {quarterHours.slice(1).map((time) => <option key={time} value={time}>{timeLabel(time)}</option>)}
              </select>
            </div>
          );
        })}
        {errors.availability && <p className="field-error">{errors.availability}</p>}
      </fieldset>
    </>
  );
}

export function CenterSelect({ centers, error }) {
  return (
    <div className="field">
      <label htmlFor="centerId">Centre affecté</label>
      <select id="centerId" name="centerId" defaultValue="" required aria-invalid={error ? true : undefined}
        aria-describedby={error ? 'centerId-error' : undefined}>
        <option value="" disabled>Sélectionner un centre actif</option>
        {centers.map(({ id, name, city }) => <option key={id} value={id}>{name} · {city}</option>)}
      </select>
      {error && <span id="centerId-error" className="field-error">{error}</span>}
    </div>
  );
}

export function ManagerFields({ centers, errors }) {
  return (
    <>
      <Field name="fullName" label="Nom complet" minLength={2} maxLength={100} error={errors.fullName} />
      <Field name="email" label="Adresse e-mail" type="email" maxLength={254} error={errors.email} />
      <CenterSelect centers={centers} error={errors.centerId} />
    </>
  );
}
