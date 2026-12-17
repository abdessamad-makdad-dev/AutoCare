import { ArrowRight } from 'lucide-react';
import { Link, useSearchParams } from 'react-router';
import { serviceCategories } from '../../../shared/services.mjs';
import garageImage from '../assets/garage.jpg';
import { useApiResource } from '../useApiResource.js';
import { CatalogState, CategoryIcon, ServiceDuration, ServiceImage, catalogCategory, formatPrice } from './presentation.jsx';
import './catalog.css';

function ServiceCard({ service, category, vehicleId }) {
  return (
    <li>
      <Link className="catalog-card" to={`/services/${encodeURIComponent(service.slug)}${vehicleId ? `?vehicule=${encodeURIComponent(vehicleId)}` : ''}`} state={{ category }}>
        <ServiceImage service={service} lazy />
        <div className="catalog-card-content">
          <span className="service-category"><CategoryIcon category={service.category} /> {catalogCategory(service.category)}</span>
          <h3>{service.name}</h3>
          <p>{service.description}</p>
          <div className="catalog-card-footer">
            {service.fromPriceMad !== null && <div className="catalog-card-price">
              <small>À partir de</small>
              <strong>{formatPrice(service.fromPriceMad)}</strong>
              {service.demoPricing && <small>Prix de démonstration</small>}
            </div>}
            <ServiceDuration minutes={service.durationMinutes} />
            <span className="catalog-arrow"><ArrowRight size={18} aria-hidden="true" /></span>
          </div>
        </div>
      </Link>
    </li>
  );
}

export function Catalog({ onSessionExpired }) {
  const [params, setParams] = useSearchParams();
  const vehicleId = params.get('vehicule');
  const category = serviceCategories.find(({ id }) => id === params.get('categorie'))?.id ?? '';
  const path = category ? `services?category=${encodeURIComponent(category)}` : 'services';
  const { data, error, reload } = useApiResource(path, onSessionExpired);
  const services = data?.services.toSorted((left, right) => (
    serviceCategories.findIndex(({ id }) => id === left.category) - serviceCategories.findIndex(({ id }) => id === right.category)
  ));

  function chooseCategory(id) {
    const next = new URLSearchParams(params);
    if (id) next.set('categorie', id);
    else next.delete('categorie');
    setParams(next);
  }

  return (
    <div className="catalog-page">
      <section className="garage-hero catalog-hero" aria-labelledby="catalog-title">
        <img src={garageImage} alt="" />
        <div className="garage-hero-content">
          <h1 id="catalog-title">Services automobiles</h1>
          <p>Comparez les formules de lavage, de vidange et d’entretien pour votre véhicule.</p>
        </div>
      </section>

      <section className="catalog-section" aria-labelledby="available-services">
        <h2 id="available-services">Nos prestations</h2>
        <div className="category-filters" role="group" aria-label="Filtrer par catégorie">
          {[{ id: '', label: 'Toutes' }, ...serviceCategories].map(({ id, label }) => (
            <button key={id} type="button" aria-pressed={category === id} onClick={() => chooseCategory(id)}>
              {id && <CategoryIcon category={id} />}{label}
            </button>
          ))}
        </div>

        {!data && <CatalogState error={error} reload={reload} loading="Chargement des prestations…" />}
        {services?.length === 0 && <div className="catalog-state">
          <p role="status">{category ? 'Aucune prestation disponible dans cette catégorie.' : 'Aucune prestation disponible pour le moment.'}</p>
          {category && <button className="button secondary" onClick={() => chooseCategory('')}>Voir toutes les prestations</button>}
        </div>}
        {services?.length > 0 && <ul className="catalog-grid">
          {services.map((service) => <ServiceCard key={service.id} service={service} category={category} vehicleId={vehicleId} />)}
        </ul>}
      </section>
    </div>
  );
}
