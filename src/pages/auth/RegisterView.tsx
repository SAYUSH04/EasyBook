import React, { useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { authErrorMessage, useAuth } from '../../context/AuthContext';
import { AuthCard, AuthError, AuthField, AuthSubmit } from '../../components/auth/AuthCard';

const MIN_PASSWORD = 8;

export const RegisterView: React.FC = () => {
  const { register } = useAuth();
  const location = useLocation();
  const from = (location.state as { from?: string } | null)?.from;
  const [form, setForm] = useState({
    name: '',
    email: '',
    phone: '',
    college: '',
    department: '',
    password: '',
    confirm: '',
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const set = (key: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setForm((f) => ({ ...f, [key]: e.target.value }));

  const validate = (): string | null => {
    if (!form.name.trim()) return 'Enter your full name.';
    if (!/^\S+@\S+\.\S+$/.test(form.email.trim())) return 'Enter a valid email address.';
    if (form.password.length < MIN_PASSWORD) return `Password must be at least ${MIN_PASSWORD} characters.`;
    if (form.password !== form.confirm) return 'Passwords do not match.';
    return null;
  };

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const problem = validate();
    if (problem) {
      setError(problem);
      return;
    }
    setError(null);
    setBusy(true);
    try {
      await register({
        name: form.name,
        email: form.email,
        password: form.password,
        phone: form.phone,
        college: form.college,
        department: form.department,
      });
      // GuestOnlyRoute redirects once signed in.
    } catch (err) {
      setError(authErrorMessage(err));
      setBusy(false);
    }
  };

  return (
    <AuthCard
      title="Create your account"
      subtitle="Register to book events, get your digital pass and download certificates."
      footer={
        <>
          Already have an account?{' '}
          <Link to="/login" state={{ from }} className="text-emerald-400 hover:text-emerald-300 font-medium">
            Sign in
          </Link>
        </>
      }
    >
      <form onSubmit={onSubmit} className="space-y-4" noValidate>
        <AuthError message={error} />
        <AuthField id="reg-name" label="Full name" autoComplete="name" required value={form.name} onChange={set('name')} disabled={busy} />
        <AuthField id="reg-email" label="Email" type="email" autoComplete="email" required value={form.email} onChange={set('email')} disabled={busy} />
        <AuthField id="reg-phone" label="Phone (optional)" type="tel" autoComplete="tel" value={form.phone} onChange={set('phone')} disabled={busy} />
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <AuthField id="reg-college" label="College (optional)" autoComplete="organization" value={form.college} onChange={set('college')} disabled={busy} />
          <AuthField id="reg-dept" label="Department (optional)" value={form.department} onChange={set('department')} disabled={busy} />
        </div>
        <AuthField
          id="reg-password"
          label="Password"
          type="password"
          autoComplete="new-password"
          required
          hint={`At least ${MIN_PASSWORD} characters.`}
          value={form.password}
          onChange={set('password')}
          disabled={busy}
        />
        <AuthField id="reg-confirm" label="Confirm password" type="password" autoComplete="new-password" required value={form.confirm} onChange={set('confirm')} disabled={busy} />
        <p className="text-[11px] text-slate-500">
          New accounts are attendee accounts. Organizer and staff access is granted by a platform admin.
        </p>
        <AuthSubmit busy={busy}>{busy ? 'Creating account…' : 'Create account'}</AuthSubmit>
      </form>
    </AuthCard>
  );
};
