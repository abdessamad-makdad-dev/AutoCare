import { useState } from 'react';
import { ArrowLeft, ArrowRight, CalendarCheck, CircleAlert, ListChecks } from 'lucide-react';
import { Link } from 'react-router';
import { authRequest } from './api.js';
import { Field } from './components.jsx';
import { EntryLayout } from '../entry/EntryLayout.jsx';
import hero from '../assets/entry-automotive.jpg';

function validate({ fullName, email, password, confirmation }, registering) {
  const errors = {};
  if (registering && (fullName.length < 2 || fullName.length > 100)) {
    errors.fullName = 'Saisissez votre nom complet (2 à 100 caractères).';
  }
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/u.test(email)) {
    errors.email = 'Saisissez une adresse e-mail valide.';
  }
  if (registering && (password.length < 12 || password.length > 128)) {
    errors.password = 'Utilisez entre 12 et 128 caractères.';
  } else if (!password || password.length > 128) {
    errors.password = 'Saisissez votre mot de passe.';
  }
  if (registering && (!confirmation || password !== confirmation)) {
    errors.confirmation = 'Les mots de passe doivent être identiques.';
  }
  return errors;
}

export function AuthPage({ registering, onAuthenticated }) {
  const [fields, setFields] = useState({});
  const [message, setMessage] = useState('');
  const [pending, setPending] = useState(false);
  const [passwordLength, setPasswordLength] = useState(0);

  async function submit(event) {
    event.preventDefault();
    if (pending) return;

    const form = event.currentTarget;
    const data = new FormData(form);
    const fullName = String(data.get('fullName') ?? '').trim();
    const email = String(data.get('email')).trim();
    const password = String(data.get('password'));
    const confirmation = String(data.get('confirmation') ?? '');
    const errors = validate({ fullName, email, password, confirmation }, registering);

    setFields(errors);
    setMessage('');
    const firstError = Object.keys(errors)[0];
    if (firstError) {
      setMessage('Vérifiez les champs indiqués.');
      requestAnimationFrame(() => form.elements.namedItem(firstError)?.focus());
      return;
    }

    setPending(true);
    try {
      const session = await authRequest(registering ? 'register' : 'login', {
        body: { email, password, ...(registering && { fullName }) },
      });
      onAuthenticated(session);
    } catch (error) {
      setMessage(error.message);
      setFields(error.fields ?? {});
      const firstServerError = Object.keys(error.fields ?? {})[0];
      if (firstServerError) requestAnimationFrame(() => form.elements.namedItem(firstServerError)?.focus());
    } finally {
      setPending(false);
    }
  }

  function clearField(event) {
    const { name } = event.target;
    if (name === 'password') setPasswordLength(event.target.value.length);
    if (fields[name] || (name === 'password' && fields.confirmation)) {
      const remaining = { ...fields, [name]: undefined, ...(name === 'password' && { confirmation: undefined }) };
      setFields(remaining);
      if (!Object.values(remaining).some(Boolean)) setMessage('');
    } else if (!Object.values(fields).some(Boolean)) setMessage('');
  }

  return (
    <EntryLayout>
      <div className="entry-auth">
        <aside className="entry-auth-story" aria-label="Votre espace AutoCare">
          <img src={hero} alt="" />
          <div className="entry-story-copy">
            <h2>Votre garage,<br />toujours à portée de main.</h2>
            <ul>
              <li><CalendarCheck size={19} aria-hidden="true" /> Vos véhicules et rendez-vous au même endroit</li>
              <li><ListChecks size={19} aria-hidden="true" /> Un suivi à chaque étape de l’entretien</li>
            </ul>
          </div>
        </aside>
        <section className="entry-auth-panel" aria-labelledby="auth-title">
          <Link className="entry-back" to="/"><ArrowLeft size={17} aria-hidden="true" /> Retour à l’accueil</Link>
          <div className="entry-auth-intro">
            <h1 id="auth-title">{registering ? 'Créer un compte' : 'Connexion'}</h1>
            <p>{registering ? 'Créez votre espace personnel pour gérer vos véhicules et vos rendez-vous.' : 'Retrouvez votre garage, vos rendez-vous et le suivi de vos prestations.'}</p>
          </div>

          <form onSubmit={submit} onChange={clearField} noValidate aria-busy={pending}>
            {registering && <Field name="fullName" label="Nom complet" autoComplete="name" maxLength={100} error={fields.fullName} />}
            <Field name="email" label="Adresse e-mail" type="email" autoComplete={registering ? 'email' : 'username'} maxLength={254} error={fields.email} />
            <Field
              name="password"
              label="Mot de passe"
              type="password"
              autoComplete={registering ? 'new-password' : 'current-password'}
              hint={registering ? <span className="entry-password-guide">
                <progress max={12} value={Math.min(passwordLength, 12)} aria-hidden="true" />
                <span role="status">{passwordLength >= 12 ? 'Longueur minimale atteinte.' : '12 caractères minimum.'}</span>
              </span> : undefined}
              maxLength={128}
              error={fields.password}
              reveal
            />
            {registering && <Field name="confirmation" label="Confirmer le mot de passe" type="password" autoComplete="new-password" maxLength={128} error={fields.confirmation} />}
            {message && <p className="message-error entry-auth-error" role="alert"><CircleAlert size={18} aria-hidden="true" />{message}</p>}
            <button className="entry-action entry-action-primary" type="submit" disabled={pending}>
              {pending ? <span role="status">{registering ? 'Création du compte…' : 'Connexion en cours…'}</span> : <>
                {registering ? 'Créer mon compte' : 'Se connecter'} <ArrowRight size={19} aria-hidden="true" />
              </>}
            </button>
          </form>

          <p className="entry-auth-switch">
            {registering ? 'Vous avez déjà un compte ?' : 'Vous n’avez pas encore de compte ?'}{' '}
            <Link to={registering ? '/connexion' : '/inscription'}>{registering ? 'Se connecter' : 'Créer un compte'}</Link>
          </p>
        </section>
      </div>
    </EntryLayout>
  );
}
