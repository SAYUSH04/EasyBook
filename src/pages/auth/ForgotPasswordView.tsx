import React, { useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { authErrorMessage, useAuth } from '../../context/AuthContext';
import { AuthCard, AuthError, AuthField, AuthSubmit } from '../../components/auth/AuthCard';

export const ForgotPasswordView: React.FC = () => {
  const { resetPassword } = useAuth();
  const location = useLocation();
  const [email, setEmail] = useState((location.state as { email?: string } | null)?.email || '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) {
      setError('Enter a valid email address.');
      return;
    }
    setError(null);
    setBusy(true);
    try {
      await resetPassword(email);
      setSent(true);
    } catch (err) {
      const code = (err as { code?: string })?.code;
      // Don't reveal whether an account exists for this email.
      if (code === 'auth/user-not-found') setSent(true);
      else setError(authErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthCard
      title="Reset your password"
      subtitle="We'll email you a link to choose a new password."
      footer={
        <Link to="/login" className="text-emerald-400 hover:text-emerald-300 font-medium">
          Back to sign in
        </Link>
      }
    >
      {sent ? (
        <div role="status" className="px-3 py-3 text-sm text-emerald-200 bg-emerald-950/40 border border-emerald-900/60 rounded-lg">
          If an account exists for <span className="font-semibold">{email.trim()}</span>, a reset link is on its way.
          Check your inbox and spam folder.
        </div>
      ) : (
        <form onSubmit={onSubmit} className="space-y-4" noValidate>
          <AuthError message={error} />
          <AuthField
            id="reset-email"
            label="Email"
            type="email"
            autoComplete="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            disabled={busy}
          />
          <AuthSubmit busy={busy}>{busy ? 'Sending…' : 'Send reset link'}</AuthSubmit>
        </form>
      )}
    </AuthCard>
  );
};
