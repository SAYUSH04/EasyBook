/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useState } from 'react';
import { BrowserRouter, Navigate, Route, Routes, useLocation, useNavigate, useParams } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext';
import { Navbar } from './components/layout/Navbar';
import { Footer } from './components/layout/Footer';
import { EventDiscoveryView } from './pages/public/EventDiscoveryView';
import { MyPassesView } from './pages/attendee/MyPassesView';
import { ProfileView } from './pages/attendee/ProfileView';
import { OrganizerWorkspaceView } from './pages/organizer/OrganizerWorkspaceView';
import { CheckInView } from './pages/staff/CheckInView';
import { CertificateVerificationView } from './components/certificates/CertificateVerificationView';
import { EventWizardModal } from './components/events/EventWizardModal';
import { LoginView } from './pages/auth/LoginView';
import { RegisterView } from './pages/auth/RegisterView';
import { ForgotPasswordView } from './pages/auth/ForgotPasswordView';
import { AccessDeniedView } from './pages/auth/AccessDeniedView';
import { GuestOnlyRoute, ProtectedRoute } from './routes/ProtectedRoute';

const ORGANIZER_ROLES = ['ORGANIZER', 'ADMIN'] as const;

/** Old links used #passes, #organizer, #verify and #verify/<id> (printed certificate QRs). Send them to the real paths. */
const LegacyHashRedirect: React.FC = () => {
  const navigate = useNavigate();
  const location = useLocation();
  useEffect(() => {
    const hash = location.hash.replace(/^#\/?/, '');
    const map: Record<string, string> = {
      events: '/events',
      passes: '/passes',
      organizer: '/organizer',
      verify: '/verify',
    };
    const certMatch = hash.match(/^verify\/([^/?#]+)/);
    if (certMatch) navigate(`/verify/${certMatch[1]}`, { replace: true });
    else if (hash && map[hash]) navigate(map[hash], { replace: true });
  }, [location.hash, navigate]);
  return null;
};

const VerifyRoute: React.FC = () => {
  const { certificateId } = useParams();
  return <CertificateVerificationView key={certificateId || 'lookup'} initialId={certificateId} />;
};

const AppShell: React.FC = () => {
  const navigate = useNavigate();
  const { currentUser } = useAuth();
  // Bumped when an event is created, so an open workspace reloads and shows it.
  const [workspaceVersion, setWorkspaceVersion] = useState(0);
  const [isWizardOpen, setIsWizardOpen] = useState<boolean>(false);
  const canCreateEvents = !!currentUser && (ORGANIZER_ROLES as readonly string[]).includes(currentUser.role);

  // Only organizers and admins can open the event wizard; everyone else is sent to sign in.
  const openWizard = () => {
    if (canCreateEvents) setIsWizardOpen(true);
    else if (!currentUser) navigate('/login', { state: { from: '/events' } });
  };

  return (
    <div className="min-h-screen flex flex-col bg-slate-950 text-slate-100 selection:bg-emerald-500 selection:text-slate-950">
      <LegacyHashRedirect />
      <Navbar openCreateModal={() => openWizard()} />

      <main className="flex-1 flex flex-col">
        <Routes>
          {/* Public */}
          <Route path="/" element={<Navigate to={{ pathname: '/events', hash: window.location.hash }} replace />} />
          <Route
            path="/events"
            element={
              <EventDiscoveryView
                onOpenWorkspace={() => navigate('/organizer')}
                onOpenPasses={() => navigate('/passes')}
                onOpenCreateWizard={() => openWizard()}
              />
            }
          />
          <Route path="/verify" element={<VerifyRoute />} />
          <Route path="/verify/:certificateId" element={<VerifyRoute />} />
          <Route path="/certificates/:certificateId" element={<VerifyRoute />} />

          {/* Signed-out only */}
          <Route element={<GuestOnlyRoute />}>
            <Route path="/login" element={<LoginView />} />
            <Route path="/register" element={<RegisterView />} />
            <Route path="/forgot-password" element={<ForgotPasswordView />} />
          </Route>

          {/* Any signed-in user */}
          <Route element={<ProtectedRoute />}>
            <Route path="/passes" element={<MyPassesView onExploreEvents={() => navigate('/events')} />} />
            <Route path="/bookings" element={<Navigate to="/passes" replace />} />
            <Route path="/check-in" element={<CheckInView />} />
            <Route path="/profile" element={<ProfileView />} />
          </Route>

          {/* Organizers and admins */}
          <Route element={<ProtectedRoute roles={[...ORGANIZER_ROLES]} />}>
            <Route path="/organizer/*" element={<OrganizerWorkspaceView key={workspaceVersion} onOpenCreateWizard={() => openWizard()} />} />
          </Route>

          <Route
            path="*"
            element={<AccessDeniedView title="Page not found" message="That page doesn't exist." />}
          />
        </Routes>
      </main>

      <Footer />

      {/* Mounted per use, so each event starts from a fresh form with the signed-in user's details. */}
      {isWizardOpen && canCreateEvents && (
        <EventWizardModal
          isOpen
          onClose={() => setIsWizardOpen(false)}
          onEventCreated={() => {
            setWorkspaceVersion((v) => v + 1);
            navigate('/organizer');
          }}
        />
      )}
    </div>
  );
};

export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <AppShell />
      </AuthProvider>
    </BrowserRouter>
  );
}
