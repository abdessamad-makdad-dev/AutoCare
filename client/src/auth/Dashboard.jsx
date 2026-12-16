import { useState } from 'react';
import { LogOut, UserRound } from 'lucide-react';
import { authRequest } from './api.js';

export function Dashboard({ user, onSignedOut }) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');

  async function logout() {
    setPending(true);
    setError('');
    try {
      await authRequest('logout', { body: {} });
      onSignedOut();
    } catch (failure) {
      setError(failure.message);
    } finally {
      setPending(false);
    }
  }

  return (
    <section className="card dashboard" aria-labelledby="dashboard-title">
      <div className="card-intro">
        <span className="intro-icon"><UserRound size={25} aria-hidden="true" /></span>
        <h1 id="dashboard-title">Tableau de bord</h1>
        <p>Bienvenue, {user.fullName}.</p>
      </div>
      <dl className="profile">
        <div><dt>Nom complet</dt><dd>{user.fullName}</dd></div>
        <div><dt>Adresse e-mail</dt><dd>{user.email}</dd></div>
      </dl>
      {error && <p className="message-error" role="alert">{error}</p>}
      <button className="button secondary" type="button" onClick={logout} disabled={pending}>
        <LogOut size={19} aria-hidden="true" />
        {pending ? 'Déconnexion…' : 'Se déconnecter'}
      </button>
    </section>
  );
}
