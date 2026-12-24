import { useState } from 'react';
import { ArrowUpRight, Building2, Plus, ShieldCheck, UsersRound } from 'lucide-react';
import { Link } from 'react-router';
import { apiRequest } from '../api.js';
import { useApiResource } from '../useApiResource.js';
import { CatalogState } from '../services/presentation.jsx';
import { AdminDialog, createInvitation, InvitationLink } from './AdminDialog.jsx';
import { CenterFields, CenterSelect, ManagerFields, centerPayload } from './AdminForms.jsx';
import './administration.css';

export function AdminDashboard({ onSessionExpired }) {
  const { data, error, reload } = useApiResource('admin/dashboard', onSessionExpired);
  return (
    <div className="admin-page">
      <section className="admin-overview">
        <div>
          <h1>Administration</h1>
          <p>Gérez les centres AutoCare et les accès des gestionnaires.</p>
        </div>
        <span className="admin-overview-icon"><ShieldCheck size={34} aria-hidden="true" /></span>
      </section>
      {data ? <dl className="admin-stats">
        <div><dt>Centres</dt><dd>{data.centers}</dd></div>
        <div><dt>Centres actifs</dt><dd>{data.activeCenters}</dd></div>
        <div><dt>Gestionnaires</dt><dd>{data.managers}</dd></div>
        <div><dt>En attente d’activation</dt><dd>{data.pendingManagers}</dd></div>
      </dl> : <CatalogState error={error} reload={reload} loading="Chargement du tableau de bord…" />}
      <div className="admin-shortcuts">
        <Link to="/administration/centres"><Building2 aria-hidden="true" /> Gérer les centres <ArrowUpRight size={19} aria-hidden="true" /></Link>
        <Link to="/administration/gestionnaires"><UsersRound aria-hidden="true" /> Gérer les gestionnaires <ArrowUpRight size={19} aria-hidden="true" /></Link>
      </div>
    </div>
  );
}

function Status({ active, pending }) {
  const label = !active ? 'Désactivé' : pending ? 'En attente d’activation' : 'Actif';
  return <span className={`admin-status${active && !pending ? ' admin-status-active' : ''}`}>{label}</span>;
}

export function AdminCenters({ onSessionExpired }) {
  const { data, error, reload } = useApiResource('admin/centers', onSessionExpired);
  const [dialog, setDialog] = useState(null);
  const [notice, setNotice] = useState('');

  async function save(values) {
    const { center, toggle } = dialog;
    const path = center ? `admin/centers/${center.id}` : 'admin/centers';
    await apiRequest(path, {
      method: center ? 'PATCH' : 'POST',
      body: toggle ? { active: !center.active } : centerPayload(values, !center),
    });
    setNotice(toggle ? (center.active ? 'Centre désactivé.' : 'Centre réactivé.') : center ? 'Centre modifié.' : 'Centre créé.');
    setDialog(null);
    reload();
  }

  const center = dialog?.center;
  const toggleLabel = center?.active ? 'Désactiver' : 'Réactiver';
  return (
    <div className="admin-page">
      <div className="admin-heading">
        <h1>Centres automobiles</h1>
        <button type="button" className="button primary" onClick={() => setDialog({})}><Plus size={18} aria-hidden="true" /> Nouveau centre</button>
      </div>
      {notice && <p className="vehicle-notice" role="status">{notice}</p>}
      {!data ? <CatalogState error={error} reload={reload} loading="Chargement des centres…" /> : data.centers.length === 0
        ? <p className="catalog-state" role="status">Aucun centre enregistré.</p> : (
          <div className="admin-table-wrap" tabIndex={0} role="region" aria-label="Liste des centres">
            <table className="admin-table">
              <thead><tr><th scope="col">Centre</th><th scope="col">État</th><th scope="col">Postes</th><th scope="col">Gestionnaires affectés</th><th scope="col">Actions</th></tr></thead>
              <tbody>{data.centers.map((item) => (
                <tr key={item.id}>
                  <th scope="row">{item.name}<small>{item.address} · {item.city}</small></th>
                  <td><Status active={item.active} /></td><td>{item.capacity}</td>
                  <td>{item.managers.length ? <ul>{item.managers.map((manager) => (
                    <li key={manager.id}>{manager.fullName}<small>{manager.active ? (manager.activationRequired ? 'En attente d’activation' : 'Actif') : 'Désactivé'}</small></li>
                  ))}</ul> : 'Aucun'}</td>
                  <td><div className="admin-row-actions">
                    <button type="button" className="button secondary" onClick={() => setDialog({ center: item })}>Modifier</button>
                    <Link className="button secondary" to={`/administration/centres/${item.id}/identite`}>Identité</Link>
                    <button type="button" className="button secondary" onClick={() => setDialog({ center: item, toggle: true })}>{item.active ? 'Désactiver' : 'Réactiver'}</button>
                  </div></td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        )}
      {dialog && <AdminDialog title={dialog.toggle ? `${toggleLabel} le centre` : center ? 'Modifier le centre' : 'Nouveau centre'}
        label={dialog.toggle ? toggleLabel : 'Enregistrer'} wide={!dialog.toggle} onClose={() => setDialog(null)} onSave={save} onSessionExpired={onSessionExpired}>
        {(errors) => dialog.toggle ? <p>{center.active
          ? `Le centre « ${center.name} » sera retiré des nouvelles réservations. Les réservations existantes resteront consultables.`
          : `Le centre « ${center.name} » sera de nouveau proposé selon ses horaires et ses prestations.`}</p>
          : <CenterFields center={center} errors={errors} />}
      </AdminDialog>}
    </div>
  );
}

export function AdminManagers({ onSessionExpired }) {
  const { data, error, reload } = useApiResource('admin/managers', onSessionExpired);
  const [dialog, setDialog] = useState(null);
  const [notice, setNotice] = useState('');
  const close = () => setDialog(null);
  const activeCenters = data?.centers.filter((center) => center.active) ?? [];

  async function save(values) {
    const { action, manager } = dialog;
    if (action === 'create' || action === 'invite') {
      const { url, digest } = await createInvitation();
      const result = await apiRequest(manager ? `admin/managers/${manager.id}/activation` : 'admin/managers', {
        method: 'POST', body: { ...Object.fromEntries(values), activationDigest: digest },
      });
      setDialog({ action: 'link', url, manager: result.manager });
      setNotice(manager ? 'Nouveau lien d’activation généré.' : 'Compte gestionnaire créé.');
    } else {
      const body = action === 'assign' ? { centerId: values.get('centerId') } : { active: !manager.active };
      const { manager: updated } = await apiRequest(`admin/managers/${manager.id}`, { method: 'PATCH', body });
      if (action === 'assign') {
        setNotice(updated.activationRequired ? 'Affectation mise à jour. Générez un nouveau lien d’activation.' : 'Affectation mise à jour.');
      } else {
        setNotice(updated.active ? 'Compte réactivé.' : 'Compte désactivé.');
      }
      close();
    }
    reload();
  }

  const manager = dialog?.manager;
  const toggle = manager?.active ? 'Désactiver' : 'Réactiver';
  const titles = { create: 'Nouveau gestionnaire', invite: 'Générer un nouveau lien', link: 'Lien d’activation', assign: 'Changer le centre affecté', toggle: `${toggle} le gestionnaire` };
  const labels = { create: 'Créer le compte', invite: 'Générer le lien', assign: 'Confirmer l’affectation', toggle };

  return (
    <div className="admin-page">
      <div className="admin-heading">
        <h1>Gestionnaires</h1>
        <button type="button" className="button primary" disabled={!activeCenters.length} onClick={() => setDialog({ action: 'create' })}>
          <Plus size={18} aria-hidden="true" /> Nouveau gestionnaire
        </button>
      </div>
      {notice && <p className="vehicle-notice" role="status">{notice}</p>}
      {data && !activeCenters.length && <p className="hint">Un <Link to="/administration/centres">centre actif</Link> est requis pour créer ou affecter un gestionnaire.</p>}
      {!data ? <CatalogState error={error} reload={reload} loading="Chargement des gestionnaires…" /> : data.managers.length === 0
        ? <p className="catalog-state" role="status">Aucun gestionnaire enregistré.</p> : (
          <div className="admin-table-wrap" tabIndex={0} role="region" aria-label="Liste des gestionnaires">
            <table className="admin-table">
              <thead><tr><th scope="col">Gestionnaire</th><th scope="col">Centre affecté</th><th scope="col">État</th><th scope="col">Actions</th></tr></thead>
              <tbody>{data.managers.map((item) => {
                const center = data.centers.find(({ id }) => id === item.centerId);
                const canReassign = activeCenters.some(({ id }) => id !== item.centerId);
                return (
                  <tr key={item.id}>
                    <th scope="row">{item.fullName}<small>{item.email}</small></th>
                    <td>{center?.name ?? 'Aucun'}{center && !center.active && <small>Centre désactivé</small>}</td>
                    <td><Status active={item.active} pending={item.activationRequired} /></td>
                    <td><div className="admin-row-actions">
                      <button className="button secondary" type="button" disabled={!canReassign} onClick={() => setDialog({ action: 'assign', manager: item })}>Réaffecter</button>
                      <button className="button secondary" type="button" onClick={() => setDialog({ action: 'toggle', manager: item })}>{item.active ? 'Désactiver' : 'Réactiver'}</button>
                      {item.active && item.activationRequired && <button className="button secondary" type="button"
                        onClick={() => setDialog({ action: 'invite', manager: item })}>Nouveau lien</button>}
                    </div></td>
                  </tr>
                );
              })}</tbody>
            </table>
          </div>
        )}
      {dialog && <AdminDialog key={dialog.action} title={titles[dialog.action]} label={labels[dialog.action]}
        onClose={close} onSave={dialog.action === 'link' ? undefined : save} onSessionExpired={onSessionExpired}>
        {(errors) => {
          switch (dialog.action) {
            case 'create': return <ManagerFields centers={activeCenters} errors={errors} />;
            case 'assign': return <>
              <p>Le changement d’affectation de {manager.fullName} fermera ses sessions et révoquera tout lien d’activation en cours.</p>
              <CenterSelect centers={activeCenters.filter(({ id }) => id !== manager.centerId)} error={errors.centerId} />
            </>;
            case 'toggle': return <p>{manager.active ? `Les sessions et le lien d’activation de ${manager.fullName} seront révoqués.`
              : `Le compte de ${manager.fullName} sera de nouveau accessible après connexion ou activation.`}</p>;
            case 'invite': return <p>Le nouveau lien de {manager.fullName} remplacera le lien précédent.</p>;
            case 'link': return <InvitationLink url={dialog.url} />;
            default: return null;
          }
        }}
      </AdminDialog>}
    </div>
  );
}
