import { useState } from 'react';
import { ArrowLeft, Check } from 'lucide-react';
import { Link, useLocation, useParams, useSearchParams } from 'react-router';
import { serviceCategories } from '../../../shared/services.mjs';
import { useApiResource } from '../useApiResource.js';
import { CatalogState, CategoryIcon, ServiceDuration, ServiceImage, catalogCategory, formatPrice } from './presentation.jsx';

function Formula({ formula, selected, onSelect }) {
  const { id, name, description, priceMad, durationMinutes, inclusions, oil } = formula;
  return (
    <article className="service-formula">
      <label className="formula-choice">
        <span>{name}</span>
        <input type="radio" name="service-formula" value={id} checked={selected} onChange={() => onSelect(id)} />
      </label>
      <p>{description}</p>
      <div className="formula-rate">
        <strong>{formatPrice(priceMad)}</strong>
        <ServiceDuration minutes={durationMinutes} />
      </div>
      <ul className="formula-inclusions" aria-label="Prestations incluses">
        {inclusions.map((item, index) => <li key={index}><Check size={17} aria-hidden="true" /> <span>{item}</span></li>)}
      </ul>
      {oil && <div className="formula-oil">
        <strong>{oil.type}</strong>
        {oil.brands.length > 0 && <ul aria-label="Marques d’huile proposées">
          {oil.brands.map(({ name, viscosity, volumeLitres }, index) => (
            <li key={index}>{[name, viscosity, volumeLitres && `${volumeLitres.toLocaleString('fr-MA')} L`].filter(Boolean).join(' · ')}</li>
          ))}
        </ul>}
      </div>}
    </article>
  );
}

function ServiceOffer({ service, vehicleId }) {
  const [selectedId, setSelectedId] = useState(null);
  const selected = service.packages.find(({ id }) => id === selectedId);

  return (
    <>
      <section className="service-detail-hero" aria-labelledby="service-title">
        <ServiceImage service={service} />
        <div className="service-detail-copy">
          <span className="service-category"><CategoryIcon category={service.category} /> {catalogCategory(service.category)}</span>
          <h1 id="service-title">{service.name}</h1>
          <p>{service.description}</p>
          <div className="service-estimate"><ServiceDuration minutes={service.durationMinutes} /> <span>Durée estimée</span></div>
        </div>
      </section>

      <fieldset className="catalog-section formula-section">
        <legend>Formules disponibles</legend>
        {service.demoPricing && <p className="catalog-demo">Prix de démonstration en dirhams marocains (MAD).</p>}
        {service.packages.length === 0 ? <p className="catalog-state" role="status">Aucune formule disponible pour cette prestation.</p> : (
          <div className="formula-grid">
            {service.packages.map((formula) => <Formula key={formula.id} formula={formula} selected={formula.id === selectedId} onSelect={setSelectedId} />)}
          </div>
        )}
      </fieldset>
      <div className="formula-summary" aria-live="polite">
        {selected && <>
          <div><small>Formule sélectionnée</small><strong>{selected.name}</strong></div>
          <ServiceDuration minutes={selected.durationMinutes} />
          <strong>{formatPrice(selected.priceMad)}</strong>
          <Link className="button primary" to={`/reserver/${service.id}/${selected.id}${vehicleId ? `?vehicule=${encodeURIComponent(vehicleId)}` : ''}`}>
            Réserver cette formule
          </Link>
        </>}
      </div>
    </>
  );
}

export function ServiceDetails({ onSessionExpired }) {
  const { id } = useParams();
  const [params] = useSearchParams();
  const vehicleId = params.get('vehicule');
  const { state } = useLocation();
  const { data, error, reload } = useApiResource(`services/${encodeURIComponent(id)}`, onSessionExpired);
  const previousCategory = serviceCategories.find((category) => category.id === state?.category)?.id;
  const returnParams = new URLSearchParams();
  if (previousCategory) returnParams.set('categorie', previousCategory);
  if (vehicleId) returnParams.set('vehicule', vehicleId);
  const returnPath = returnParams.size ? `/services?${returnParams}` : '/services';

  return (
    <div className="catalog-page">
      <Link className="garage-return" to={returnPath}><ArrowLeft size={17} aria-hidden="true" /> Retour aux services</Link>
      {data ? <ServiceOffer key={data.service.id} service={data.service} vehicleId={vehicleId} /> : <>
        <h1 className="catalog-status-title">{error?.status === 404 ? 'Service indisponible' : 'Détail du service'}</h1>
        <CatalogState error={error} reload={reload} loading="Chargement du service…" />
      </>}
    </div>
  );
}
