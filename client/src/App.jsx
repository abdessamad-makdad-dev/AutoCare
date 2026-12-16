import { useCallback, useEffect, useState } from 'react';
import { Link, Navigate, Outlet, Route, Routes } from 'react-router';
import { AuthPage } from './auth/AuthPage.jsx';
import { Dashboard } from './auth/Dashboard.jsx';
import { authRequest } from './auth/api.js';
import { Layout } from './auth/components.jsx';
import { Garage } from './vehicles/Garage.jsx';
import { AddVehicle, EditVehicle } from './vehicles/VehicleEditor.jsx';
import { Catalog } from './services/Catalog.jsx';
import { ServiceDetails } from './services/ServiceDetails.jsx';

export function App() {
  const [session, setSession] = useState(undefined);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const signOut = useCallback(() => setSession(null), []);

  useEffect(() => {
    const controller = new AbortController();
    authRequest('me', { signal: controller.signal }).then((current) => {
      if (!controller.signal.aborted) setSession(current);
    }).catch((failure) => {
      if (controller.signal.aborted) return;
      if (failure.status === 401) setSession(null);
      else setError(failure.message);
    });

    return () => controller.abort();
  }, [attempt]);

  useEffect(() => {
    if (!session) return;
    const remaining = Math.max(0, session.expiresAt - Date.now());
    const timer = window.setTimeout(() => setSession(null), remaining);
    return () => window.clearTimeout(timer);
  }, [session]);

  if (session === undefined) {
    return (
      <Layout>
        <div className="card status-card">
          {error ? <>
            <p role="alert">{error}</p>
            <button className="button secondary" onClick={() => { setError(''); setAttempt(attempt + 1); }}>Réessayer</button>
          </> : <p role="status">Vérification de votre session…</p>}
        </div>
      </Layout>
    );
  }

  const landing = session ? '/tableau-de-bord' : '/connexion';

  return (
    <Layout signedIn={Boolean(session)}>
      <Routes>
        <Route path="/" element={<Navigate to={landing} replace />} />
        <Route path="/inscription" element={session ? <Navigate to={landing} replace /> : <AuthPage key="register" registering onAuthenticated={setSession} />} />
        <Route path="/connexion" element={session ? <Navigate to={landing} replace /> : <AuthPage key="login" onAuthenticated={setSession} />} />
        <Route element={session ? <Outlet /> : <Navigate to="/connexion" replace />}>
          <Route path="/tableau-de-bord" element={session && <Dashboard user={session.user} onSignedOut={signOut} />} />
          <Route path="/mes-vehicules" element={<Garage onSessionExpired={signOut} />} />
          <Route path="/mes-vehicules/ajouter" element={<AddVehicle onSessionExpired={signOut} />} />
          <Route path="/mes-vehicules/:id/modifier" element={<EditVehicle onSessionExpired={signOut} />} />
          <Route path="/services" element={<Catalog onSessionExpired={signOut} />} />
          <Route path="/services/:id" element={<ServiceDetails onSessionExpired={signOut} />} />
        </Route>
        <Route path="*" element={
          <section className="card status-card" aria-labelledby="not-found-title">
            <h1 id="not-found-title">Page introuvable</h1>
            <p>Cette adresse ne correspond à aucune page AutoCare.</p>
            <Link className="button primary" to={landing}>
              {session ? 'Retour au tableau de bord' : 'Aller à la connexion'}
            </Link>
          </section>
        } />
      </Routes>
    </Layout>
  );
}
