import { useCallback, useEffect, useState } from 'react';
import { Link, Navigate, Outlet, Route, Routes, useLocation } from 'react-router';
import { AuthPage } from './auth/AuthPage.jsx';
import { Dashboard } from './dashboard/Dashboard.jsx';
import { authRequest } from './auth/api.js';
import { Layout } from './auth/components.jsx';
import { Garage } from './vehicles/Garage.jsx';
import { AddVehicle, EditVehicle } from './vehicles/VehicleEditor.jsx';
import { Catalog } from './services/Catalog.jsx';
import { ServiceDetails } from './services/ServiceDetails.jsx';
import { BookingFlow } from './bookings/BookingFlow.jsx';
import { BookingConfirmation, MyBookings } from './bookings/MyBookings.jsx';
import { ManagerBookingDetails, ManagerBookings } from './bookings/ManagerBookings.jsx';
import { Account } from './account/Account.jsx';
import { Welcome } from './entry/Welcome.jsx';
import { AdminCenters, AdminDashboard, AdminManagers } from './admin/Administration.jsx';
import { ActivateManager } from './admin/ActivateManager.jsx';
import { AdminCenterIdentity, AdminDocumentDetail, AdminDocuments } from './admin/AdminDocuments.jsx';
import { VerifyDocument } from './documents/DocumentDetails.jsx';

export function App() {
  const { pathname } = useLocation();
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

  if (pathname.startsWith('/verification/')) {
    return <Routes><Route path="/verification/:token" element={<VerifyDocument />} /></Routes>;
  }

  if (session === undefined) {
    if (pathname === '/') return <Welcome />;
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

  const manager = session?.user.role === 'manager';
  const admin = session?.user.role === 'admin';
  const landing = admin ? '/administration' : manager ? '/gestionnaire' : session ? '/tableau-de-bord' : '/connexion';

  return (
    <Routes>
      <Route path="/" element={session ? <Navigate to={landing} replace /> : <Welcome />} />
      <Route path="/inscription" element={session ? <Navigate to={landing} replace /> : <AuthPage key="register" registering onAuthenticated={setSession} />} />
      <Route path="/connexion" element={session ? <Navigate to={landing} replace /> : <AuthPage key="login" onAuthenticated={setSession} />} />
      <Route path="/activer-gestionnaire" element={<ActivateManager />} />
      <Route element={<Layout user={session?.user} onSignedOut={signOut}><Outlet /></Layout>}>
        <Route element={session && !manager && !admin ? <Outlet /> : <Navigate to={landing} replace />}>
          <Route path="/tableau-de-bord" element={session && <Dashboard user={session.user} onSignedOut={signOut} />} />
          <Route path="/mes-vehicules" element={<Garage onSessionExpired={signOut} />} />
          <Route path="/mes-vehicules/ajouter" element={<AddVehicle onSessionExpired={signOut} />} />
          <Route path="/mes-vehicules/:id/modifier" element={<EditVehicle onSessionExpired={signOut} />} />
          <Route path="/services" element={<Catalog onSessionExpired={signOut} />} />
          <Route path="/services/:id" element={<ServiceDetails onSessionExpired={signOut} />} />
          <Route path="/reserver/:serviceId/:packageId" element={<BookingFlow onSessionExpired={signOut} />} />
          <Route path="/mes-reservations" element={<MyBookings onSessionExpired={signOut} />} />
          <Route path="/mes-reservations/:id" element={<BookingConfirmation onSessionExpired={signOut} />} />
        </Route>
        <Route element={admin ? <Outlet /> : <Navigate to={landing} replace />}>
          <Route path="/administration" element={<AdminDashboard onSessionExpired={signOut} />} />
          <Route path="/administration/centres" element={<AdminCenters onSessionExpired={signOut} />} />
          <Route path="/administration/centres/:id/identite" element={<AdminCenterIdentity onSessionExpired={signOut} />} />
          <Route path="/administration/gestionnaires" element={<AdminManagers onSessionExpired={signOut} />} />
          <Route path="/administration/documents" element={<AdminDocuments onSessionExpired={signOut} />} />
          <Route path="/administration/documents/:id" element={<AdminDocumentDetail onSessionExpired={signOut} />} />
        </Route>
        <Route element={manager ? <Outlet /> : <Navigate to={landing} replace />}>
          <Route path="/gestionnaire" element={session && <Dashboard user={session.user} onSignedOut={signOut} manager />} />
          <Route path="/gestionnaire/reservations" element={<ManagerBookings onSessionExpired={signOut} />} />
          <Route path="/gestionnaire/reservations/:id" element={<ManagerBookingDetails onSessionExpired={signOut} />} />
        </Route>
        <Route element={session ? <Outlet /> : <Navigate to="/connexion" replace />}>
          <Route path="/mon-compte" element={session && <Account key="profile" user={session.user} onSessionChanged={setSession} onSessionExpired={signOut} />} />
          <Route path="/mon-compte/parametres" element={session && <Account key="settings" user={session.user} onSessionChanged={setSession} onSessionExpired={signOut} settings />} />
        </Route>
        <Route path="*" element={
          <section className="card status-card" aria-labelledby="not-found-title">
            <h1 id="not-found-title">Page introuvable</h1>
            <p>Cette adresse ne correspond à aucune page AutoCare.</p>
            <Link className="button primary" to={landing}>
              {admin ? 'Retour à l’administration' : manager ? 'Retour à l’espace gestionnaire' : session ? 'Retour au tableau de bord' : 'Aller à la connexion'}
            </Link>
          </section>
        } />
      </Route>
    </Routes>
  );
}
