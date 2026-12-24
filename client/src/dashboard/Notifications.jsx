import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowUpRight, Bell, BellOff, Check } from 'lucide-react';
import { Link } from 'react-router';
import { apiRequest } from '../api.js';

const dateFormatter = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Africa/Casablanca' });

export function useNotifications(open, onSessionExpired, enabled = true) {
  const [count, setCount] = useState(null);
  const [items, setItems] = useState(null);
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);
  const controller = useRef(null);

  const refresh = useCallback(async () => {
    controller.current?.abort();
    const request = new AbortController();
    controller.current = request;
    try {
      const data = await apiRequest(open ? 'notifications' : 'notifications/unread-count', { signal: request.signal });
      if (request.signal.aborted) return;
      setCount(data.unreadCount);
      if (open) setItems(data.notifications);
      setError('');
    } catch (failure) {
      if (request.signal.aborted) return;
      if (failure.status === 401) onSessionExpired();
      else setError(failure.message);
    }
  }, [open, onSessionExpired]);

  useEffect(() => {
    if (!enabled) return;
    void refresh();
    function refreshVisible() {
      if (!document.hidden) void refresh();
    }
    const timer = window.setInterval(refreshVisible, 30_000);
    document.addEventListener('visibilitychange', refreshVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', refreshVisible);
      controller.current?.abort();
    };
  }, [enabled, refresh]);

  async function markRead(id) {
    if (pending) return;
    setPending(true);
    setError('');
    try {
      await apiRequest(id ? `notifications/${id}/read` : 'notifications/read-all', { method: 'PATCH', body: {} });
      await refresh();
    } catch (failure) {
      if (failure.status === 401) onSessionExpired();
      else setError(failure.message);
    } finally { setPending(false); }
  }

  return { open, count, items, error, pending, refresh, markRead };
}

export function NotificationCenter({ state, manager, onNavigate }) {
  const { items, count, open, error, pending, markRead, refresh } = state;
  if (!open) return null;
  const base = manager ? '/gestionnaire/reservations' : '/mes-reservations';

  return (
    <section id="header-notifications" className="header-popover notification-center" aria-labelledby="notifications-title">
      <div className="dashboard-section-title">
        <h2 id="notifications-title">Notifications récentes</h2>
        <button type="button" className="button secondary" disabled={!count || pending} onClick={() => void markRead()}><Check size={17} aria-hidden="true" /> Tout marquer comme lu</button>
      </div>
      {error && <div className="notification-error"><p className="message-error" role="alert">{error}</p><button className="button secondary" onClick={refresh}>Réessayer</button></div>}
      {!items && !error && <p role="status" className="dashboard-empty">Chargement des notifications…</p>}
      {items?.length === 0 && <p role="status" className="dashboard-empty"><BellOff size={18} aria-hidden="true" /> Vous n’avez aucune notification.</p>}
      {items?.length > 0 && <ul className="notification-list">{items.map((item) => (
        <li key={item.id} className={item.readAt ? undefined : 'notification-unread'}>
          <span className="dashboard-mark"><Bell size={18} aria-hidden="true" /></span>
          <div><strong>{item.title}</strong><p>{item.message}</p>
            <time dateTime={item.createdAt}>{dateFormatter.format(new Date(item.createdAt))}</time>
            {!item.readAt && <span className="notification-state">Non lue</span>}
          </div>
          <div className="notification-links">
            <Link to={`${base}/${item.bookingId}`} onClick={onNavigate}>Voir la réservation <ArrowUpRight size={15} aria-hidden="true" /></Link>
            {!item.readAt && <button type="button" disabled={pending} onClick={() => void markRead(item.id)}>Marquer comme lue</button>}
          </div>
        </li>
      ))}</ul>}
    </section>
  );
}
