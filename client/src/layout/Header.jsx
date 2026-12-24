import { useEffect, useRef, useState } from 'react';
import { Bell, CarFront, ChevronDown, Menu, Settings, UserRound } from 'lucide-react';
import { Link, NavLink, useLocation } from 'react-router';
import { SignOutButton } from '../auth/SignOutButton.jsx';
import { NotificationCenter, useNotifications } from '../dashboard/Notifications.jsx';
import './header.css';

const clientLinks = [
  ['/tableau-de-bord', 'Tableau de bord'], ['/mes-vehicules', 'Mes véhicules'], ['/services', 'Services'], ['/mes-reservations', 'Mes réservations'],
];
const managerLinks = [['/gestionnaire', 'Tableau du centre'], ['/gestionnaire/reservations', 'Réservations']];
const adminLinks = [['/administration', 'Administration'], ['/administration/centres', 'Centres'],
  ['/administration/gestionnaires', 'Gestionnaires'], ['/administration/documents', 'Documents']];

export function Brand() {
  return <Link className="brand" to="/" aria-label="AutoCare, accueil">
    <span className="brand-icon"><CarFront size={22} aria-hidden="true" /></span>
    Auto<span>Care</span>
  </Link>;
}

function roleLinks(links, onClick) {
  return links.map(([path, label]) => (
    <NavLink key={path} to={path} end={path === '/gestionnaire' || path === '/administration'} onClick={onClick}>{label}</NavLink>
  ));
}

function SignedInHeader({ user, onSignedOut }) {
  const location = useLocation();
  const [disclosure, setDisclosure] = useState(null);
  const active = disclosure?.locationKey === location.key ? disclosure.name : null;
  const manager = user.role === 'manager';
  const admin = user.role === 'admin';
  const links = admin ? adminLinks : manager ? managerLinks : clientLinks;
  const notifications = useNotifications(active === 'notifications', onSignedOut, !admin);
  const actions = useRef(null);
  const trigger = useRef(null);
  const initials = user.fullName.trim().split(/\s+/u).slice(0, 2).map((name) => Array.from(name)[0]).join('').toLocaleUpperCase('fr');

  function close() { setDisclosure(null); }

  function toggle(name, event) {
    trigger.current = event.currentTarget;
    setDisclosure(active === name ? null : { name, locationKey: location.key });
  }

  useEffect(() => {
    if (!active) return;
    function dismiss(event) {
      if (!actions.current?.contains(event.target)) setDisclosure(null);
    }
    function escape(event) {
      if (event.key === 'Escape') {
        setDisclosure(null);
        trigger.current?.focus();
      }
    }
    document.addEventListener('pointerdown', dismiss);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerdown', dismiss);
      document.removeEventListener('keydown', escape);
    };
  }, [active]);

  const count = notifications.count;
  const notificationLabel = count ? `Notifications (${count} non ${count === 1 ? 'lue' : 'lues'})` : 'Notifications';

  return (
    <header className="app-header">
      <div className="app-header-inner">
        <Brand />
        <nav className="app-nav" aria-label="Navigation principale">{roleLinks(links, close)}</nav>
        <div className="header-actions" ref={actions}>
          <button type="button" className="header-button header-menu-button" aria-label="Menu de navigation" aria-expanded={active === 'navigation'}
            aria-controls={active === 'navigation' ? 'header-mobile-nav' : undefined} onClick={(event) => toggle('navigation', event)}><Menu size={22} aria-hidden="true" /></button>
          {active === 'navigation' && <nav id="header-mobile-nav" className="header-popover header-mobile-nav" aria-label="Navigation mobile">{roleLinks(links, close)}</nav>}
          {!admin && <><button type="button" className="header-button header-bell" aria-label={notificationLabel} aria-expanded={active === 'notifications'}
            aria-controls={active === 'notifications' ? 'header-notifications' : undefined} onClick={(event) => toggle('notifications', event)}>
            <Bell size={22} aria-hidden="true" />
            {count > 0 && <span className="notification-count" aria-hidden="true">{count > 99 ? '99+' : count}</span>}
          </button>
          <NotificationCenter state={notifications} manager={manager} onNavigate={close} /></>}
          <button type="button" className="header-button header-avatar-button" aria-label={`Compte de ${user.fullName}`} aria-expanded={active === 'account'}
            aria-controls={active === 'account' ? 'header-account' : undefined} onClick={(event) => toggle('account', event)}>
            <span className="header-avatar" aria-hidden="true">{initials}</span><ChevronDown size={15} aria-hidden="true" />
          </button>
          {active === 'account' && <section className="header-popover account-menu" id="header-account" aria-label="Menu du compte">
            <div className="account-menu-identity"><strong>{user.fullName}</strong><span>{user.email}</span><small>{admin ? 'Administrateur' : manager ? 'Gestionnaire' : 'Client'}</small></div>
            <Link to="/mon-compte" onClick={close}><UserRound size={17} aria-hidden="true" /> Mon profil</Link>
            <Link to="/mon-compte/parametres" onClick={close}><Settings size={17} aria-hidden="true" /> Paramètres du compte</Link>
            <SignOutButton onSignedOut={onSignedOut} />
          </section>}
        </div>
      </div>
    </header>
  );
}

export function Header({ user, onSignedOut }) {
  return user ? <SignedInHeader user={user} onSignedOut={onSignedOut} /> : (
    <header className="site-header"><Brand /></header>
  );
}
