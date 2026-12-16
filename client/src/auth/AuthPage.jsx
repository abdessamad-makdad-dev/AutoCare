import { useState } from 'react';
import { ArrowRight, ShieldCheck, UserRoundPlus } from 'lucide-react';
import { Link } from 'react-router';
import { authRequest } from './api.js';
import { Field } from './components.jsx';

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
  const Icon = registering ? UserRoundPlus : ShieldCheck;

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
    if (fields[name]) setFields({ ...fields, [name]: undefined });
  }

  return (
    <section className="card auth-card" aria-labelledby="auth-title">
      <div className="card-intro">
        <span className="intro-icon"><Icon size={25} aria-hidden="true" /></span>
        <h1 id="auth-title">{registering ? 'Créer un compte' : 'Connexion'}</h1>
        <p>{registering ? 'Renseignez vos informations pour créer votre espace AutoCare.' : 'Connectez-vous à votre espace AutoCare.'}</p>
      </div>

      <form onSubmit={submit} onChange={clearField} noValidate aria-busy={pending}>
        {registering && <Field name="fullName" label="Nom complet" autoComplete="name" maxLength={100} error={fields.fullName} />}
        <Field name="email" label="Adresse e-mail" type="email" autoComplete={registering ? 'email' : 'username'} maxLength={254} error={fields.email} />
        <Field
          name="password"
          label="Mot de passe"
          type="password"
          autoComplete={registering ? 'new-password' : 'current-password'}
          hint={registering ? '12 caractères minimum.' : undefined}
          maxLength={128}
          error={fields.password}
          reveal
        />
        {registering && <Field name="confirmation" label="Confirmer le mot de passe" type="password" autoComplete="new-password" maxLength={128} error={fields.confirmation} />}
        {message && <p className="message-error" role="alert">{message}</p>}
        <button className="button primary submit" type="submit" disabled={pending}>
          {pending ? 'Veuillez patienter…' : registering ? 'Créer mon compte' : 'Se connecter'}
          {!pending && <ArrowRight size={19} aria-hidden="true" />}
        </button>
      </form>

      <p className="auth-switch">
        {registering ? 'Vous avez déjà un compte ?' : 'Vous n’avez pas encore de compte ?'}{' '}
        <Link to={registering ? '/connexion' : '/inscription'}>{registering ? 'Se connecter' : 'Créer un compte'}</Link>
      </p>
    </section>
  );
}
