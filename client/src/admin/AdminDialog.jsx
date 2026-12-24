import { useEffect, useRef, useState } from 'react';
import { Copy } from 'lucide-react';
import { Field } from '../auth/components.jsx';

export function AdminDialog({ title, label, onClose, onSave, onSessionExpired, children, wide }) {
  const dialog = useRef(null);
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState(null);

  useEffect(() => {
    const modal = dialog.current;
    const previousFocus = document.activeElement;
    modal.showModal();
    return () => { modal.close(); previousFocus?.focus(); };
  }, []);

  async function submit(event) {
    event.preventDefault();
    if (!onSave || pending) return;
    setPending(true);
    setFailure(null);
    try {
      await onSave(new FormData(event.currentTarget));
    } catch (error) {
      if (error.status === 401) onSessionExpired();
      else setFailure(error);
    } finally {
      setPending(false);
    }
  }

  return (
    <dialog ref={dialog} className={`vehicle-dialog admin-dialog${wide ? ' admin-dialog-wide' : ''}`} aria-labelledby="admin-dialog-title"
      onCancel={(event) => { event.preventDefault(); if (!pending) onClose(); }}>
      <h2 id="admin-dialog-title">{title}</h2>
      <form onSubmit={submit}>
        {children(failure?.fields ?? {})}
        {failure && <p role="alert" className="message-error">{failure.message}</p>}
        <div className="admin-dialog-actions">
          <button className="button secondary" type="button" disabled={pending} onClick={onClose} autoFocus>{onSave ? 'Annuler' : 'Fermer'}</button>
          {onSave && <button className="button primary" type="submit" disabled={pending}>{pending ? 'Enregistrement…' : label}</button>}
        </div>
      </form>
    </dialog>
  );
}

export async function createInvitation() {
  if (!window.crypto?.subtle) throw new Error('Ouvrez AutoCare sur une adresse HTTPS ou locale pour générer un lien.');
  const hex = (bytes) => Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
  const token = hex(window.crypto.getRandomValues(new Uint8Array(32)));
  const digest = await window.crypto.subtle.digest('SHA-256', new TextEncoder().encode(token));
  return { url: `${window.location.origin}/activer-gestionnaire#${token}`, digest: hex(new Uint8Array(digest)) };
}

export function InvitationLink({ url }) {
  const [notice, setNotice] = useState('');

  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      setNotice('Lien copié.');
    } catch {
      setNotice('Sélectionnez le lien pour le copier manuellement.');
    }
  }

  return (
    <>
      <p>Transmettez ce lien au gestionnaire par un canal privé. Il permet de définir le mot de passe une seule fois et expire après 24 heures.</p>
      <Field name="activation-link" label="Lien d’activation" value={url} readOnly onFocus={(event) => event.target.select()} />
      <button type="button" className="button secondary" onClick={copy}><Copy size={16} aria-hidden="true" /> Copier le lien</button>
      {notice && <p className="hint" role="status">{notice}</p>}
    </>
  );
}
