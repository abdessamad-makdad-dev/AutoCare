import { useState } from 'react';
import { ArrowRight, Bell, Building2, ShieldCheck, UserRound } from 'lucide-react';
import { Link, NavLink } from 'react-router';
import { Field } from '../auth/components.jsx';
import { apiRequest } from '../api.js';
import { CatalogState } from '../services/presentation.jsx';
import { useApiResource } from '../useApiResource.js';
import './account.css';

function AccountForm({ title, icon: Icon, label, endpoint, prepare, onSaved, onSessionExpired, children }) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [fields, setFields] = useState({});
  const [success, setSuccess] = useState('');

  async function submit(event) {
    event.preventDefault();
    if (pending) return;
    const form = event.currentTarget;
    setPending(true);
    setFields({});
    setError('');
    setSuccess('');
    try {
      const body = prepare(new FormData(form));
      const result = await apiRequest(`account/${endpoint}`, { method: 'PATCH', body });
      for (const input of form.querySelectorAll('input[type="password"], input[autocomplete="current-password"], input[autocomplete="new-password"], input[name="confirmAction"]')) {
        if (input.type === 'checkbox') input.checked = false;
        else input.value = '';
      }
      onSaved(result);
      setSuccess('Les modifications ont été enregistrées.');
    } catch (failure) {
      if (failure.status === 401) onSessionExpired();
      else {
        setFields(failure.fields ?? {});
        setError(failure.message);
      }
    } finally { setPending(false); }
  }

  return (
    <section className="account-card">
      <h2><span><Icon size={19} aria-hidden="true" /></span>{title}</h2>
      <form onSubmit={submit}>
        {children(fields)}
        {error && <p className="message-error" role="alert">{error}</p>}
        {success && <p className="account-success" role="status">{success}</p>}
        <div className="account-actions"><button className="button primary" disabled={pending} type="submit">{pending ? 'Enregistrement…' : label}</button></div>
      </form>
    </section>
  );
}

export function Account({ user, onSessionChanged, onSessionExpired, settings = false }) {
  const { data, error, reload } = useApiResource('account', onSessionExpired);
  const [savedPreferences, setSavedPreferences] = useState(null);
  const manager = user.role === 'manager';
  const admin = user.role === 'admin';
  const shared = { onSessionExpired };
  const preferences = savedPreferences ?? data?.profile.preferences;
  return (
    <div className="account-page">
      <div className="account-heading"><h1>Mon compte</h1><p>{admin ? 'Espace administrateur' : manager ? 'Espace gestionnaire' : 'Espace client'}</p></div>
      <nav className="account-tabs" aria-label="Navigation du compte">
        <NavLink to="/mon-compte" end>Mon profil</NavLink><NavLink to="/mon-compte/parametres">Paramètres du compte</NavLink>
      </nav>
      {!data ? <CatalogState error={error} reload={reload} loading="Chargement du compte…" /> : !settings ? (
        <div className="account-grid">
          <AccountForm {...shared} title="Informations personnelles" icon={UserRound} endpoint="profile" label="Enregistrer le nom"
            prepare={(values) => ({ fullName: values.get('fullName') })} onSaved={onSessionChanged}>
            {(fields) => <Field key={user.fullName} name="fullName" label="Nom complet" autoComplete="name" minLength={2} maxLength={100} defaultValue={user.fullName} error={fields.fullName} />}
          </AccountForm>
          <AccountForm {...shared} title="Adresse e-mail" icon={UserRound} endpoint="profile" label="Modifier l’adresse e-mail"
            prepare={(values) => ({ email: values.get('email'), currentPassword: values.get('emailPassword') })} onSaved={onSessionChanged}>
            {(fields) => <>
              <Field key={user.email} name="email" label="Adresse e-mail" type="email" autoComplete="email" maxLength={254} defaultValue={user.email} error={fields.email} />
              <Field name="emailPassword" label="Mot de passe actuel" type="password" autoComplete="current-password" maxLength={128} error={fields.currentPassword} />
              <p className="hint">La nouvelle adresse servira immédiatement à la connexion. AutoCare ne vérifie pas la propriété de l’adresse par e-mail.</p>
              <label className="account-check"><input type="checkbox" name="confirmAction" required /> Je confirme le changement d’adresse et la fermeture des autres sessions.</label>
            </>}
          </AccountForm>
          {manager ? <section className="account-card account-context">
            <h2><span><Building2 size={19} aria-hidden="true" /></span>Centre affecté</h2>
            {data.profile.center ? <><strong>{data.profile.center.name}</strong><p>{data.profile.center.city}{data.profile.center.active ? '' : ' · Inactif'}</p></> : <p>Aucun centre disponible.</p>}
          </section> : !admin && <section className="account-card account-context">
            <h2><span><UserRound size={19} aria-hidden="true" /></span>Mes véhicules</h2>
            <Link className="button secondary" to="/mes-vehicules">Ouvrir mon garage <ArrowRight size={17} aria-hidden="true" /></Link>
          </section>}
        </div>
      ) : (
        <div className="account-grid">
          <AccountForm {...shared} title="Mot de passe" icon={ShieldCheck} endpoint="password" label="Changer le mot de passe"
            prepare={(values) => {
              const newPassword = values.get('newPassword');
              if (newPassword !== values.get('confirmPassword')) {
                throw Object.assign(new Error('Les nouveaux mots de passe doivent être identiques.'), { fields: { confirmPassword: 'Saisissez à nouveau le nouveau mot de passe.' } });
              }
              return { currentPassword: values.get('currentPassword'), newPassword };
            }} onSaved={onSessionChanged}>
            {(fields) => <>
              <Field name="currentPassword" label="Mot de passe actuel" type="password" autoComplete="current-password" maxLength={128} error={fields.currentPassword} />
              <Field name="newPassword" label="Nouveau mot de passe" type="password" autoComplete="new-password" minLength={12} maxLength={128} error={fields.newPassword} hint="Au moins 12 caractères." />
              <Field name="confirmPassword" label="Confirmer le nouveau mot de passe" type="password" autoComplete="new-password" minLength={12} maxLength={128} error={fields.confirmPassword} />
              <label className="account-check"><input type="checkbox" name="confirmAction" required /> Je confirme la fermeture des autres sessions.</label>
            </>}
          </AccountForm>
          {!admin && <AccountForm {...shared} title="Préférences de notifications" icon={Bell} endpoint="preferences" label="Enregistrer les préférences"
            prepare={(values) => ({ booking: values.has('booking'), ...(!manager && { tracking: values.has('tracking') }) })}
            onSaved={(result) => setSavedPreferences(result.preferences)}>
            {() => <>
              <label className="account-check"><input type="checkbox" name="booking" defaultChecked={preferences.booking} /> {manager ? 'Nouvelles réservations du centre' : 'Confirmations de réservation'}</label>
              {!manager && <label className="account-check"><input type="checkbox" name="tracking" defaultChecked={preferences.tracking} /> Changements de statut des prestations</label>}
              <p className="hint">{manager ? 'Ces préférences s’appliquent aux prochaines notifications dans AutoCare.'
                : 'L’avis de récupération du véhicule reste actif avec ces réglages.'}</p>
            </>}
          </AccountForm>}
        </div>
      )}
    </div>
  );
}
