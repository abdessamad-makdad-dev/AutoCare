import { Link } from 'react-router';
import { Brand } from '../layout/Header.jsx';
import './entry.css';

export function EntryLayout({ children, home = false }) {
  return (
    <div className="entry-shell">
      <header className="entry-header">
        <div className="entry-header-inner">
          <Brand />
          {home && <nav className="entry-header-actions" aria-label="Accès à AutoCare">
            <Link to="/connexion">Se connecter</Link>
            <Link to="/inscription" className="entry-header-register">Créer un compte</Link>
          </nav>}
        </div>
      </header>
      <main className="entry-main">{children}</main>
    </div>
  );
}
