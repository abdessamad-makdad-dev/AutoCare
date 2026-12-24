import { useEffect, useState } from 'react';
import { KeyRound } from 'lucide-react';
import { Link, useLocation } from 'react-router';
import { apiRequest } from '../api.js';
import { Field, Layout } from '../auth/components.jsx';

export function ActivateManager() {
  const { hash, pathname, search } = useLocation();
  const [token, setToken] = useState(() => hash.slice(1));
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [complete, setComplete] = useState(false);
  const validLink = /^[a-f0-9]{64}$/.test(token);

  useEffect(() => {
    if (hash) window.history.replaceState(window.history.state, '', pathname + search);
  }, [hash, pathname, search]);

  async function submit(event) {
    event.preventDefault();
    if (pending) return;
    const form = event.currentTarget;
    const data = new FormData(form);
    const password = data.get('newPassword');
    if (password !== data.get('confirmation')) {
      setError('Les deux mots de passe doivent être identiques.');
      return;
    }
    setPending(true);
    setError('');
    try {
      await apiRequest('auth/activate-manager', { method: 'POST', body: { token, password } });
      form.reset();
      setToken('');
      setComplete(true);
    } catch (failure) {
      setError(failure.message);
    } finally {
      setPending(false);
    }
  }

  return (
    <Layout>
      <section className="card auth-card" aria-labelledby="activate-title">
        <div className="card-intro">
          <span className="intro-icon"><KeyRound size={24} aria-hidden="true" /></span>
          <h1 id="activate-title">Activer mon compte gestionnaire</h1>
          {complete ? <p role="status">Votre mot de passe a été enregistré. Vous pouvez vous connecter.</p>
            : <p>Définissez votre mot de passe pour accéder à l’espace de votre centre.</p>}
        </div>
        {complete ? <Link className="button primary" to="/connexion">Se connecter</Link> : validLink ? (
          <form onSubmit={submit}>
            <Field name="newPassword" label="Mot de passe" type="password" autoComplete="new-password" minLength={12} maxLength={128}
              hint="Au moins 12 caractères." reveal />
            <Field name="confirmation" label="Confirmer le mot de passe" type="password" autoComplete="new-password" minLength={12} maxLength={128} />
            {error && <p className="message-error" role="alert">{error}</p>}
            <button className="button primary" type="submit" disabled={pending}>{pending ? 'Activation…' : 'Activer mon compte'}</button>
          </form>
        ) : <p className="message-error" role="alert">Ouvrez le lien transmis par votre administrateur pour activer votre compte.</p>}
      </section>
    </Layout>
  );
}
