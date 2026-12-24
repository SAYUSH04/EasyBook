import React from 'react';
import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { UserRole } from '../types';
import { AuthLoadingScreen } from '../components/auth/AuthLoadingScreen';
import { AccessDeniedView } from '../pages/auth/AccessDeniedView';

interface ProtectedRouteProps {
  /** Roles allowed through. Omit to allow any signed-in user. */
  roles?: UserRole[];
}

/**
 * Gate for routes that need a signed-in user, and optionally a role.
 * This only controls navigation; Firestore security rules are what actually protect data.
 */
export const ProtectedRoute: React.FC<ProtectedRouteProps> = ({ roles }) => {
  const { currentUser, firebaseUser, loading, profileError, refreshProfile } = useAuth();
  const location = useLocation();

  if (loading) return <AuthLoadingScreen />;

  if (!firebaseUser) {
    return <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />;
  }

  if (!currentUser) {
    return (
      <AccessDeniedView
        title="Profile unavailable"
        message={profileError || 'Your profile could not be loaded.'}
        actionLabel="Try again"
        onAction={refreshProfile}
      />
    );
  }

  if (roles && !roles.includes(currentUser.role)) {
    return (
      <AccessDeniedView
        title="You don't have access to this page"
        message={`This area is for ${roles.map((r) => r.toLowerCase()).join(' or ')} accounts. You are signed in as ${currentUser.role.toLowerCase()}.`}
      />
    );
  }

  return <Outlet />;
};

/** For /login, /register and /forgot-password: send signed-in users onward. */
export const GuestOnlyRoute: React.FC = () => {
  const { firebaseUser, currentUser, loading } = useAuth();
  const location = useLocation();
  if (loading) return <AuthLoadingScreen />;
  if (firebaseUser && currentUser) {
    const from = (location.state as { from?: string } | null)?.from;
    return <Navigate to={from || homePathFor(currentUser.role)} replace />;
  }
  return <Outlet />;
};

export function homePathFor(role: UserRole): string {
  return role === 'ORGANIZER' || role === 'ADMIN' ? '/organizer' : '/events';
}
