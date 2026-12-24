import React, { useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import { AuthError, AuthField } from '../../components/auth/AuthCard';
import { Badge } from '../../components/common/Badge';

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
    <div className="max-w-2xl mx-auto w-full px-4 sm:px-6 py-10 space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-ink">Your profile</h1>
        <p className="text-sm text-soft mt-1">{currentUser.email}</p>
      </div>

      <div className="flex flex-wrap items-center gap-3 text-sm text-soft">
        <span>Role:</span>
        <Badge status="APPROVED" label={currentUser.role} />
        {currentOrg && (
          <>
            <span className="ml-2">Organization:</span>
            <span className="text-ink">{currentOrg.name}</span>
          </>
        )}
      </div>

      <form onSubmit={onSubmit} className="bg-white border border-line rounded-2xl p-6 space-y-4" noValidate>
        <AuthError message={error} />
        <AuthField id="p-name" label="Full name" value={form.name} onChange={set('name')} disabled={busy} />
        <AuthField id="p-phone" label="Phone" type="tel" value={form.phone} onChange={set('phone')} disabled={busy} />
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <AuthField id="p-college" label="College" value={form.college} onChange={set('college')} disabled={busy} />
          <AuthField id="p-dept" label="Department" value={form.department} onChange={set('department')} disabled={busy} />
        </div>
        <div className="flex items-center gap-3">
          <button
            type="submit"
            disabled={busy}
            className="px-4 py-2 text-sm font-semibold text-white bg-brand hover:bg-brand-deep disabled:opacity-60 rounded-xl"
          >
            {busy ? 'Saving…' : 'Save changes'}
          </button>
          {saved && <span className="text-sm text-brand" role="status">Saved</span>}
        </div>
      </form>
    </div>
  );
};
