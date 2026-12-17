import { useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { Header } from '../layout/Header.jsx';

export function Layout({ children, user, onSignedOut }) {
  return (
    <div className="shell">
      <Header user={user} onSignedOut={onSignedOut} />
      <main className="page">{children}</main>
    </div>
  );
}

export function Field({ name, label, type = 'text', hint, error, reveal = false, required = true, ...props }) {
  const [visible, setVisible] = useState(false);
  const description = error ? `${name}-error` : hint ? `${name}-hint` : undefined;

  return (
    <div className="field">
      <label htmlFor={name}>{label}</label>
      <div className="field-control">
        <input
          {...props}
          id={name}
          name={name}
          type={visible ? 'text' : type}
          aria-invalid={error ? 'true' : undefined}
          aria-describedby={description}
          className={reveal ? 'with-toggle' : undefined}
          required={required}
        />
        {reveal && (
          <button
            type="button"
            className="visibility"
            onClick={() => setVisible(!visible)}
            aria-label={visible ? 'Masquer le mot de passe' : 'Afficher le mot de passe'}
          >
            {visible ? <EyeOff size={19} aria-hidden="true" /> : <Eye size={19} aria-hidden="true" />}
          </button>
        )}
      </div>
      {error ? <span className="field-error" id={`${name}-error`}>{error}</span> :
        hint && <span className="hint" id={`${name}-hint`}>{hint}</span>}
    </div>
  );
}
