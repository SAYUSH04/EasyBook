import React, { useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { authErrorMessage, useAuth } from '../../context/AuthContext';
import { AuthCard, AuthError, AuthField, AuthSubmit } from '../../components/auth/AuthCard';

export const LoginView: React.FC = () => {
  const { login } = useAuth();
  const location = useLocation();
  const from = (location.state as { from?: string } | null)?.from;
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      await login(email, password);
      // GuestOnlyRoute redirects once the profile has loaded.
    } catch (err) {
      setError(authErrorMessage(err));
      setBusy(false);
    }
  };

  return (
    <AuthCard
      title="Sign in"
      subtitle={from ? 'Sign in to continue.' : 'Welcome back to EasyBook.'}
      footer={
        <>
          New to EasyBook?{' '}
          <Link to="/register" state={{ from }} className="text-emerald-400 hover:text-emerald-300 font-medium">
            Create an account
          </Link>
        </>
      }
    >
      <form onSubmit={onSubmit} className="space-y-4" noValidate>
        <AuthError message={error} />
        <AuthField
          id="login-email"
          label="Email"
          type="email"
          autoComplete="email"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          disabled={busy}
        />
        <AuthField
          id="login-password"
          label="Password"
          type="password"
          autoComplete="current-password"
          required
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          disabled={busy}
        />
        <div className="flex justify-end -mt-1">
          <Link to="/forgot-password" state={{ email }} className="text-xs text-slate-400 hover:text-emerald-300">
            Forgot password?
          </Link>
        </div>
        <AuthSubmit busy={busy}>{busy ? 'Signing in…' : 'Sign in'}</AuthSubmit>
      </form>
    </AuthCard>
  );
};
