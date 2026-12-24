import { useEffect, useRef, useState } from 'react';
import { Download, FileCheck2 } from 'lucide-react';
import { useParams } from 'react-router';
import { apiRequest } from '../api.js';
import { Layout } from '../auth/components.jsx';
import { CatalogState, formatPrice } from '../services/presentation.jsx';
import { useApiResource } from '../useApiResource.js';
import './documents.css';

export const documentStatuses = {
  pending: 'En attente de signature', partial: 'Partiellement signé', signed: 'Signé par les deux parties',
};
const date = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Africa/Casablanca' });
export const documentDate = (value) => date.format(new Date(value));
const ignoreExpiry = () => {};

export function DownloadDocument({ path, reference, onSessionExpired }) {
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);
  async function download() {
    setError('');
    setPending(true);
    try {
      const response = await fetch(`/api/${path}`, { credentials: 'same-origin' });
      if (response.status === 401) return onSessionExpired();
      if (!response.ok || response.headers.get('content-type')?.split(';')[0] !== 'application/pdf') {
        const problem = await response.json().catch(() => null);
        throw new Error(problem?.message ?? 'Le PDF est indisponible.');
      }
      const url = URL.createObjectURL(await response.blob());
      const link = document.createElement('a');
      link.href = url;
      link.download = `${reference}.pdf`;
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (failure) {
      setError(failure.message);
    } finally {
      setPending(false);
    }
  }
  return <div>
    <button className="button secondary" type="button" onClick={download} disabled={pending}>
      <Download size={17} aria-hidden="true" /> {pending ? 'Préparation du téléchargement…' : 'Télécharger le PDF'}
    </button>
    {error && <p className="message-error" role="alert">{error}</p>}
  </div>;
}

export function DocumentSummary({ document: record }) {
  const { snapshot, version, signatures } = record;
  return <>
    <div className="document-meta">
      <strong>{record.reference}</strong>
      <span className="booking-badge">{documentStatuses[record.status]}</span>
      {snapshot.demo && <span className="document-demo">Document de démonstration</span>}
    </div>
    <dl className="document-summary">
      <div><dt>Émission</dt><dd>{documentDate(record.issuedAt)} · Version {version}</dd></div>
      <div><dt>Centre émetteur</dt><dd>{snapshot.center.name}<small>{snapshot.center.address} · {snapshot.center.city}</small>
        {(snapshot.center.phone || snapshot.center.email) && <small>{[snapshot.center.phone, snapshot.center.email].filter(Boolean).join(' · ')}</small>}
        {snapshot.center.professional && <small>{snapshot.center.professional.type} {snapshot.center.professional.value}</small>}
      </dd></div>
      <div><dt>Client et véhicule</dt><dd>{snapshot.clientName}<small>{snapshot.vehicleName} · {snapshot.vehiclePlate}</small></dd></div>
      <div><dt>Prestation</dt><dd>{snapshot.serviceName} · {snapshot.packageName}<small>{documentDate(snapshot.startsAt)}</small></dd></div>
      <div><dt>Montant prévu</dt><dd>{formatPrice(snapshot.priceMad)}<small>
        Paiement prévu sur place{snapshot.demoPricing && ' · Prix de démonstration'}</small></dd></div>
      {snapshot.completedAt && <div><dt>Fin de prestation</dt><dd>{documentDate(snapshot.completedAt)}</dd></div>}
      <div><dt>Restitution</dt><dd>{documentDate(snapshot.returnedAt)}<small>{snapshot.returnedBy ?? 'Gestionnaire non renseigné'}</small></dd></div>
    </dl>
    <dl className="document-signers">
      {Object.entries({ manager: 'Gestionnaire', client: 'Client' }).map(([role, label]) => (
        <div key={role}><dt>Signature {label.toLowerCase()}</dt>
          <dd>{signatures[role] ? <>{signatures[role].name}<small>{documentDate(signatures[role].at)} · Version {signatures[role].version}</small></>
            : 'Signature non recueillie'}</dd></div>
      ))}
    </dl>
    {snapshot.center.stampDigest && <p className="hint">
      Cachet du centre · identité v{snapshot.center.identityVersion} · {signatures.manager ? 'apposé' : 'prévu après validation du gestionnaire'}
    </p>}
  </>;
}

function SignaturePad({ strokes, setStrokes, disabled }) {
  const canvas = useRef(null);
  const pointer = useRef(null);
  useEffect(() => {
    const { width, height } = canvas.current;
    const context = canvas.current.getContext('2d');
    context.clearRect(0, 0, width, height);
    context.strokeStyle = '#244981';
    context.lineWidth = 3;
    context.lineJoin = 'round';
    context.lineCap = 'round';
    for (const stroke of strokes) {
      context.beginPath();
      stroke.forEach(([x, y], index) => {
        if (index) context.lineTo(x * width, y * height);
        else context.moveTo(x * width, y * height);
      });
      context.stroke();
    }
  }, [strokes]);

  function point(event) {
    const bounds = event.currentTarget.getBoundingClientRect();
    return [(event.clientX - bounds.left) / bounds.width, (event.clientY - bounds.top) / bounds.height]
      .map((value) => Math.round(Math.max(0, Math.min(1, value)) * 10000) / 10000);
  }

  function start(event) {
    if (disabled || !event.isPrimary || event.button !== 0 || strokes.length >= 40) return;
    pointer.current = event.pointerId;
    event.currentTarget.setPointerCapture(event.pointerId);
    const first = point(event);
    setStrokes((previous) => [...previous, [first]]);
  }

  function move(event) {
    if (pointer.current !== event.pointerId || disabled) return;
    if (event.buttons === 0) {
      pointer.current = null;
      return;
    }
    const next = point(event);
    setStrokes((previous) => {
      if (previous.reduce((sum, stroke) => sum + stroke.length, 0) >= 1460) return previous;
      const [x, y] = previous.at(-1).at(-1);
      if (Math.hypot(x - next[0], y - next[1]) < 0.004) return previous;
      return [...previous.slice(0, -1), [...previous.at(-1), next]];
    });
  }

  function stop(event) {
    if (pointer.current === event.pointerId) pointer.current = null;
  }

  return <>
    <canvas className="signature-pad" ref={canvas} width="640" height="210" role="img" aria-label="Zone de signature à la souris ou au doigt"
      onPointerDown={start} onPointerMove={move} onPointerUp={stop} onPointerCancel={stop} />
    <button type="button" className="button secondary" disabled={!strokes.length || disabled}
      onClick={() => setStrokes([])}>Effacer le tracé</button>
  </>;
}

function SignDocument({ document, path, onSaved, onSessionExpired }) {
  const [strokes, setStrokes] = useState([]);
  const [accepted, setAccepted] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');

  async function submit(event) {
    event.preventDefault();
    setPending(true);
    setError('');
    try {
      await apiRequest(`${path}/signature`, {
        method: 'POST', body: { accepted, strokes, version: document.version, digest: document.contentDigest },
      });
      onSaved();
    } catch (failure) {
      if (failure.status === 401) onSessionExpired();
      else setError(failure.message);
    } finally {
      setPending(false);
    }
  }
  return <form className="document-sign-form" onSubmit={submit}>
    <h3>Apposer ma signature</h3>
    <p>Tracez votre signature à la souris ou au doigt.</p>
    <SignaturePad strokes={strokes} setStrokes={setStrokes} disabled={pending} />
    <label className="document-check"><input type="checkbox" required checked={accepted} disabled={pending}
      onChange={(event) => setAccepted(event.target.checked)} /> J’ai consulté la version {document.version} du bon et je confirme son contenu.</label>
    {error && <p className="message-error" role="alert">{error}</p>}
    <button type="submit" className="button primary" disabled={pending || !accepted || !strokes.some((stroke) => stroke.length > 1)}>
      {pending ? 'Enregistrement…' : 'Valider ma signature'}
    </button>
  </form>;
}

export function BookingDocumentPanel({ bookingId, role, readOnly, onSessionExpired }) {
  const path = `documents/${role}/${bookingId}`;
  const { data, error, reload } = useApiResource(path, onSessionExpired);
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState('');
  const [notice, setNotice] = useState('');

  async function prepare() {
    setFailure('');
    setPending(true);
    try {
      await apiRequest(path, { method: 'POST', body: {} });
      setNotice('Le bon a été préparé.');
      reload();
    } catch (error) {
      if (error.status === 401) onSessionExpired();
      else setFailure(error.message);
    } finally {
      setPending(false);
    }
  }
  const record = data?.document;
  return <section className="booking-document" aria-labelledby="booking-document-title">
    <h2 id="booking-document-title"><FileCheck2 size={22} aria-hidden="true" /> Bon de prestation et de restitution</h2>
    {notice && <p className="vehicle-notice" role="status">{notice}</p>}
    {!data ? <CatalogState error={error} reload={reload} loading="Chargement du bon…" /> : record ? <>
      <DocumentSummary document={record} />
      <div className="document-actions">
        <DownloadDocument path={`${path}/pdf`} reference={record.reference} onSessionExpired={onSessionExpired} />
        {record.status !== 'signed' && <button className="button secondary" type="button" onClick={reload}>Actualiser le bon</button>}
      </div>
      {!readOnly && !record.signatures[role] && <SignDocument key={record.contentDigest} document={record} path={path} onSessionExpired={onSessionExpired}
        onSaved={() => { setNotice('Votre signature a été enregistrée.'); reload(); }} />}
    </> : <>
      <p>{role === 'manager' && !readOnly ? 'Préparez le bon pour permettre la validation par les deux parties.' : 'Le bon n’a pas encore été préparé par le centre.'}</p>
      {role === 'manager' && !readOnly && <button className="button primary" type="button" onClick={prepare} disabled={pending}>
        {pending ? 'Préparation…' : 'Préparer le bon'}
      </button>}
      {role === 'client' && <button className="button secondary" type="button" onClick={reload}>Actualiser le bon</button>}
    </>}
    {failure && <p className="message-error" role="alert">{failure}</p>}
  </section>;
}

export function VerifyDocument() {
  const { token } = useParams();
  const { data, error, reload } = useApiResource(`documents/verify/${encodeURIComponent(token)}`, ignoreExpiry);
  const [comparison, setComparison] = useState(null);
  const comparisonRequest = useRef(0);
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(window.location.hostname);

  async function compare(event) {
    const request = ++comparisonRequest.current;
    const file = event.target.files[0];
    setComparison(null);
    if (!file) return;
    const report = (message) => {
      if (request === comparisonRequest.current) setComparison({ token, message });
    };
    if (file.size > 6 * 1024 * 1024) return report('Choisissez un PDF de 6 Mo maximum.');
    report('Comparaison du fichier…');
    try {
      const bytes = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
      const hash = Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, '0')).join('');
      report(hash === data.pdfDigest ? 'Ce fichier correspond au PDF final conservé.' : 'Ce fichier diffère du PDF final conservé.');
    } catch {
      report('Impossible de lire le fichier.');
    }
  }

  return <Layout>
    <meta name="robots" content="noindex, nofollow" />
    <meta name="referrer" content="no-referrer" />
    <section className="card document-verification">
      <h1>Vérification du bon</h1>
      {local && <p className="vehicle-notice">Environnement local. Cette vérification est accessible dans cette instance de démonstration.</p>}
      {!data ? <CatalogState error={error} reload={reload} loading="Vérification de la référence…" /> : <>
        <dl className="document-summary">
          <div><dt>Référence</dt><dd>{data.reference}</dd></div>
          <div><dt>Centre émetteur</dt><dd>{data.center}</dd></div>
          <div><dt>Émission</dt><dd>{documentDate(data.issuedAt)} · Version {data.version}</dd></div>
          <div><dt>État documentaire</dt><dd>{documentStatuses[data.status]}</dd></div>
          <div><dt>Intégrité</dt><dd>{{ verified: 'PDF final contrôlé', pending: 'PDF final en attente', mismatch: 'Intégrité non confirmée' }[data.integrity]}</dd></div>
        </dl>
        {data.pdfDigest && <div className="document-digest"><strong>Empreinte SHA-256 du PDF final</strong><code>{data.pdfDigest}</code></div>}
        {data.pdfDigest && window.crypto?.subtle && <div className="field">
          <label htmlFor="compare-pdf">Comparer un fichier PDF sur cet appareil</label>
          <input id="compare-pdf" type="file" accept="application/pdf,.pdf" onChange={compare} />
          {comparison?.token === token && <p role="status">{comparison.message}</p>}
        </div>}
      </>}
      <p className="hint">La vérification porte sur la référence et l’intégrité technique du bon. Elle n’a pas valeur de certification juridique.</p>
    </section>
  </Layout>;
}
