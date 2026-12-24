import { useState } from 'react';
import { ArrowLeft, ArrowRight, Search } from 'lucide-react';
import { Link, useParams, useSearchParams } from 'react-router';
import { apiRequest } from '../api.js';
import { Field } from '../auth/components.jsx';
import { DocumentSummary, DownloadDocument, documentDate, documentStatuses } from '../documents/DocumentDetails.jsx';
import { CatalogState } from '../services/presentation.jsx';
import { useApiResource } from '../useApiResource.js';

export function AdminDocuments({ onSessionExpired }) {
  const [params, setParams] = useSearchParams();
  const { data, error, reload } = useApiResource(`admin/documents?${params}`, onSessionExpired);
  function filter(event) {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    setParams(new URLSearchParams(Array.from(values.entries()).map(([key, value]) => [key, value.trim()]).filter(([, value]) => value)));
  }
  function page(value) {
    const next = new URLSearchParams(params);
    next.set('page', value);
    setParams(next);
  }
  return <div className="admin-page">
    <h1>Documents</h1>
    <form className="document-filter" key={params.toString()} onSubmit={filter}>
      <div className="field">
        <label htmlFor="document-center">Centre</label>
        <select id="document-center" name="center" defaultValue={params.get('center') ?? ''}>
          <option value="">Tous les centres</option>
          {!data && params.get('center') && <option value={params.get('center')}>Centre sélectionné</option>}
          {data?.centers.map(({ id, name, city }) => <option key={id} value={id}>{name} · {city}</option>)}
        </select>
      </div>
      <Field name="reference" label="Référence" required={false} maxLength={27} placeholder="AC-…" defaultValue={params.get('reference') ?? ''} />
      <div className="field">
        <label htmlFor="document-status">État documentaire</label>
        <select id="document-status" name="status" defaultValue={params.get('status') ?? ''}>
          <option value="">Tous les états</option>
          {Object.entries(documentStatuses).map(([status, label]) => <option key={status} value={status}>{label}</option>)}
        </select>
      </div>
      <Field name="from" label="Émis du" type="date" required={false} defaultValue={params.get('from') ?? ''} />
      <Field name="to" label="Au" type="date" required={false} defaultValue={params.get('to') ?? ''} />
      <div className="document-actions">
        <button className="button primary" type="submit"><Search size={17} aria-hidden="true" /> Filtrer</button>
        {params.size > 0 && <button type="button" className="button secondary" onClick={() => setParams({})}>Effacer les filtres</button>}
      </div>
    </form>
    {!data ? <CatalogState error={error} reload={reload} loading="Chargement des bons…" /> : data.documents.length ? <>
      <div className="admin-table-wrap" tabIndex={0} role="region" aria-label="Liste des bons">
        <table className="admin-table">
          <thead><tr><th scope="col">Référence</th><th scope="col">Centre</th><th scope="col">Émission</th><th scope="col">État</th></tr></thead>
          <tbody>{data.documents.map((item) => <tr key={item.id}>
            <th scope="row"><Link to={`${item.id}?${params}`}>{item.reference}</Link></th>
            <td>{item.center}</td><td>{documentDate(item.issuedAt)}</td><td>{documentStatuses[item.status]}</td>
          </tr>)}</tbody>
        </table>
      </div>
    </> : <p className="catalog-state" role="status">Aucun bon pour ces critères.</p>}
    {data && (data.total > data.limit || data.page > 1) && <div className="document-actions" role="navigation" aria-label="Pages de documents">
      <button className="button secondary" type="button" disabled={data.page <= 1} onClick={() => page(data.page - 1)}>
        <ArrowLeft size={17} aria-hidden="true" /> Précédente
      </button>
      <span>Page {data.page}</span>
      <button className="button secondary" type="button" disabled={data.page * data.limit >= data.total} onClick={() => page(data.page + 1)}>
        Suivante <ArrowRight size={17} aria-hidden="true" />
      </button>
    </div>}
  </div>;
}

const auditLabels = { view: 'Consultation du bon', download: 'Téléchargement du PDF' };
export function AdminDocumentDetail({ onSessionExpired }) {
  const { id } = useParams();
  const [params] = useSearchParams();
  const path = `admin/documents/${encodeURIComponent(id)}`;
  const { data, error, reload } = useApiResource(path, onSessionExpired);
  const record = data?.document;
  return <div className="admin-page">
    <Link className="garage-return" to={`/administration/documents?${params}`}><ArrowLeft size={17} aria-hidden="true" /> Retour aux documents</Link>
    <h1>Bon de prestation et de restitution</h1>
    {record ? <>
      <section className="document-surface">
        <DocumentSummary document={record} />
        <div className="document-actions">
          <DownloadDocument path={`${path}/pdf`} reference={record.reference} onSessionExpired={onSessionExpired} />
          <a className="button secondary" href={record.snapshot.verificationUrl} target="_blank" rel="noreferrer">Vérifier la référence</a>
        </div>
      </section>
      <section className="document-surface">
        <h2>Traçabilité du bon</h2>
        <p>Préparé par {data.preparedBy.name} le {documentDate(record.issuedAt)}.</p>
        {record.finalizedAt && <p>PDF finalisé le {documentDate(record.finalizedAt)}.</p>}
        <p><strong>{{ verified: 'Intégrité du PDF final confirmée', pending: 'PDF final en attente', mismatch: 'Intégrité non confirmée' }[data.integrity]}</strong></p>
        <div className="document-digest"><strong>Empreinte du contenu validé</strong><code>{record.contentDigest}</code></div>
        {record.pdfDigest && <div className="document-digest"><strong>Empreinte du PDF final</strong><code>{record.pdfDigest}</code></div>}
        <h3>Accès administratifs récents</h3>
        <ul className="document-events">{data.events.map((event) => <li key={event._id}>
          <strong>{auditLabels[event.action]}</strong> · {event.actorName} · {documentDate(event.at)}
        </li>)}</ul>
        <button className="button secondary" type="button" onClick={reload}>Actualiser le journal</button>
      </section>
    </> : <CatalogState error={error} reload={reload} loading="Chargement du bon…" />}
  </div>;
}

const identityChanges = { email: 'e-mail', phone: 'téléphone', professional: 'identifiant professionnel', logo: 'logo', stamp: 'cachet' };

function encodeImage(file) {
  return new Promise((resolve, reject) => {
    if (file.size > 256 * 1024 || !['image/png', 'image/jpeg'].includes(file.type)) {
      reject(new Error('Choisissez une image PNG ou JPEG de 256 Ko maximum.'));
      return;
    }
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error('Impossible de lire cette image.'));
    reader.readAsDataURL(file);
  });
}

function AssetField({ kind, label, present }) {
  return <fieldset className="admin-fieldset">
    <legend>{label}</legend>
    <Field name={kind} label="Choisir un fichier PNG ou JPEG" type="file" accept="image/png,image/jpeg"
      hint={present ? 'Un fichier est enregistré. Un nouvel envoi le remplacera.' : '256 Ko et un million de pixels maximum.'} required={false} />
    {present && <label className="document-check"><input type="checkbox" name={`remove-${kind}`} /> Retirer des prochains bons</label>}
  </fieldset>;
}

export function AdminCenterIdentity({ onSessionExpired }) {
  const { id } = useParams();
  const path = `admin/center-identities/${encodeURIComponent(id)}`;
  const { data, error, reload } = useApiResource(path, onSessionExpired);
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState('');
  const [notice, setNotice] = useState('');

  async function save(event) {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    setPending(true);
    setFailure('');
    setNotice('');
    try {
      const { identity } = data;
      const body = { version: identity.version, phone: values.get('phone'), email: values.get('email') };
      const value = values.get('professionalId').trim();
      const type = values.get('professionalType');
      if (value && (identity.professional?.type !== type || identity.professional?.value !== value.toUpperCase())) {
        body.professional = { value, type, verified: values.has('professionalVerified') };
      } else if (!value && identity.professional) body.professional = null;
      for (const kind of ['logo', 'stamp']) {
        const file = values.get(kind);
        const remove = values.has(`remove-${kind}`);
        if (file?.size && remove) throw new Error('Choisissez le remplacement ou le retrait du fichier.');
        if (file?.size) body[kind] = await encodeImage(file);
        else if (remove) body[kind] = null;
      }
      if (body.stamp) body.stampAuthorized = values.has('stampAuthorized');
      await apiRequest(path, { method: 'PATCH', body });
      setNotice('L’identité du centre a été enregistrée.');
      reload();
    } catch (error) {
      if (error.status === 401) onSessionExpired();
      else setFailure(error.message);
    } finally {
      setPending(false);
    }
  }

  return <div className="admin-page">
    <Link className="garage-return" to="/administration/centres"><ArrowLeft size={17} aria-hidden="true" /> Retour aux centres</Link>
    <div><h1>Identité documentaire</h1>{data && <p>{data.center.name} · Version {data.identity.version}</p>}</div>
    {notice && <p className="vehicle-notice" role="status">{notice}</p>}
    {!data ? <CatalogState error={error} reload={reload} loading="Chargement de l’identité du centre…" /> : <>
      <form className="document-surface document-sign-form" key={data.identity.version} onSubmit={save}>
        <Field name="email" type="email" label="Adresse e-mail du centre" defaultValue={data.identity.email} maxLength={254} required={false} />
        <Field name="phone" type="tel" label="Téléphone du centre" defaultValue={data.identity.phone} maxLength={29} required={false} />
        <fieldset className="admin-fieldset">
          <legend>Identifiant professionnel vérifié</legend>
          <div className="document-actions">
            <div className="field"><label htmlFor="professionalType">Type d’identifiant</label>
              <select id="professionalType" name="professionalType" defaultValue={data.identity.professional?.type ?? 'ICE'}>
                <option>ICE</option><option>RC</option><option>IF</option>
              </select>
            </div>
            <Field name="professionalId" label="Identifiant" required={false} maxLength={40} defaultValue={data.identity.professional?.value} />
          </div>
          <label className="document-check"><input type="checkbox" name="professionalVerified" /> Je confirme avoir vérifié l’identifiant renseigné.</label>
        </fieldset>
        <AssetField kind="logo" label="Logo du centre" present={data.identity.logo} />
        {data.center.demo ? <p className="hint">Le cachet est indisponible pour les centres de démonstration.</p> : <>
          <AssetField kind="stamp" label="Cachet du centre" present={data.identity.stamp} />
          <label className="document-check"><input type="checkbox" name="stampAuthorized" /> Je confirme être autorisé à enregistrer le cachet fourni.</label>
        </>}
        {failure && <p className="message-error" role="alert">{failure}</p>}
        <div className="document-actions">
          <button className="button primary" type="submit" disabled={pending}>{pending ? 'Enregistrement…' : 'Enregistrer l’identité'}</button>
          <button className="button secondary" type="button" disabled={pending} onClick={reload}>Actualiser</button>
        </div>
      </form>
      <section className="document-surface">
        <h2>Historique de l’identité</h2>
        {data.history.length ? <ul className="document-events">{data.history.map((entry) => (
          <li key={entry.version}><strong>Version {entry.version}</strong> · {entry.authorName} · {documentDate(entry.at)}
            <small>{entry.changes.map((key) => identityChanges[key]).join(', ')}</small>
          </li>
        ))}</ul> : <p>Aucun changement enregistré.</p>}
      </section>
    </>}
  </div>;
}
