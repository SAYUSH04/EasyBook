import React, { useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import { AuthError, AuthField } from '../../components/auth/AuthCard';
import { sentenceCase } from '../../utils/formatters';

export const ProfileView: React.FC = () => {
  const { currentUser, currentOrg, updateProfile } = useAuth();
  const [form, setForm] = useState({
    name: currentUser?.name || '',
    phone: currentUser?.phone || '',
    college: currentUser?.college || '',
    department: currentUser?.department || '',
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  if (!currentUser) return null;

  const set = (key: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) => {
    setSaved(false);
    setForm((f) => ({ ...f, [key]: e.target.value }));
  };

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.name.trim()) {
      setError('Name cannot be empty.');
      return;
    }
    setError(null);
    setBusy(true);
    try {
      await updateProfile(form);
      setSaved(true);
    } catch (err) {
      setError((err as Error).message || 'Could not save your profile.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="page-in w-full max-w-xl mx-auto px-4 sm:px-6 pt-8 pb-12 space-y-6">
      <div>
        <h1 className="text-2xl font-semibold">Your profile</h1>
        <p className="mt-1 text-soft break-words">{currentUser.email}</p>
        <p className="text-soft">
          {sentenceCase(currentUser.role)}
          {currentOrg && `, ${currentOrg.name}`}
        </p>
      </div>

      <form onSubmit={onSubmit} className="space-y-4" noValidate>
        <AuthError message={error} />
        <AuthField id="p-name" label="Full name" value={form.name} onChange={set('name')} disabled={busy} />
        <AuthField id="p-phone" label="Phone" type="tel" value={form.phone} onChange={set('phone')} disabled={busy} />
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <AuthField id="p-college" label="College" value={form.college} onChange={set('college')} disabled={busy} />
          <AuthField id="p-dept" label="Department" value={form.department} onChange={set('department')} disabled={busy} />
        </div>
        <div className="flex items-center gap-3">
          <button type="submit" disabled={busy} className="btn btn-primary">
            {busy ? 'Saving…' : 'Save changes'}
          </button>
          {saved && <span className="text-good font-medium" role="status">Saved</span>}
        </div>
      </form>
    </div>
  );
};
