import { useState } from 'react';
import { LogOut } from 'lucide-react';
import { authRequest } from './api.js';

export function SignOutButton({ onSignedOut }) {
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
    <>
      {error && <p className="message-error" role="alert">{error}</p>}
      <button className="button secondary" type="button" onClick={logout} disabled={pending}>
        <LogOut size={19} aria-hidden="true" />
        {pending ? 'Déconnexion…' : 'Se déconnecter'}
      </button>
    </>
  );
}
