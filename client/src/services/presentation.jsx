import { useState } from 'react';
import { CarFront, Clock, Droplet, Sparkles, Wrench } from 'lucide-react';
import { serviceCategories } from '../../../shared/services.mjs';

const icons = { 'car-wash': Sparkles, 'oil-change': Droplet, maintenance: Wrench };
const money = new Intl.NumberFormat('fr-MA', { style: 'currency', currency: 'MAD', currencyDisplay: 'code', minimumFractionDigits: 0 });

export function catalogCategory(id) {
  return serviceCategories.find((category) => category.id === id)?.label ?? 'Services';
}

export function CategoryIcon({ category, size = 18 }) {
  const Icon = icons[category] ?? CarFront;
  return <Icon size={size} aria-hidden="true" />;
}

export function ServiceImage({ service, lazy = false }) {
  const { imageUrl, category } = service;
  const [failed, setFailed] = useState(null);
  return (
    <div className="service-image">
      {imageUrl && imageUrl !== failed ? (
        <img src={imageUrl} alt="" loading={lazy ? 'lazy' : 'eager'} referrerPolicy="no-referrer" onError={() => setFailed(imageUrl)} />
      ) : <CategoryIcon category={category} size={34} />}
    </div>
  );
}

export function ServiceDuration({ minutes }) {
  const hours = Math.floor(minutes / 60);
  const remainder = minutes % 60;
  const duration = hours ? `${hours} h${remainder ? ` ${remainder} min` : ''}` : `${minutes} min`;
  return <span className="service-duration"><Clock size={16} aria-hidden="true" /> {duration}</span>;
}

export function formatPrice(priceMad) {
  return money.format(priceMad);
}

export function CatalogState({ error, reload, loading }) {
  return (
    <div className="catalog-state">
      {error ? (
        <>
          <p role="alert">{error.message}</p>
          {error.status !== 404 && <button className="button secondary" onClick={reload}>Réessayer</button>}
        </>
      ) : <p role="status">{loading}</p>}
    </div>
  );
}
