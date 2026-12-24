import React from 'react';
import { Mascot } from '../mascot/Mascot';

interface AuthCardProps {
  title: string;
  subtitle?: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
}

export const AuthCard: React.FC<AuthCardProps> = ({ title, subtitle, children, footer }) => (
  <div className="flex-1 bg-sun flex items-start sm:items-center justify-center px-4 pt-2 pb-12 sm:py-12">
    <div className="w-full max-w-md">
      <Mascot className="w-40 mx-auto -mb-5" />
      <div className="relative bg-white rounded-3xl p-6 sm:p-8">
        <h1 className="text-3xl font-extrabold leading-tight">{title}</h1>
        {subtitle && <p className="mt-0.5 text-soft">{subtitle}</p>}
        <div className="mt-5">{children}</div>
      </div>
      {footer && <div className="mt-5 text-center [&_a]:text-ink [&_a]:font-semibold [&_a]:underline [&_a]:underline-offset-4">{footer}</div>}
    </div>
  </div>
);

interface FieldProps extends React.InputHTMLAttributes<HTMLInputElement> {
  label: string;
  hint?: string;
}

export const AuthField: React.FC<FieldProps> = ({ label, hint, id, ...rest }) => (
  <label htmlFor={id} className="block">
    <span className="block font-medium mb-1">{label}</span>
    <input
      id={id}
      {...rest}
      className="field"
    />
    {hint && <span className="block mt-1 text-[13px] text-soft">{hint}</span>}
  </label>
);

export const AuthError: React.FC<{ message: string | null }> = ({ message }) =>
  message ? (
    <div role="alert" className="px-3 py-2.5 text-sm text-bad bg-bad-soft border border-bad-line rounded-xl">
      {message}
    </div>
  ) : null;

export const AuthSubmit: React.FC<{ busy: boolean; children: React.ReactNode }> = ({ busy, children }) => (
  <button
    type="submit"
    disabled={busy}
    className="btn btn-primary w-full"
  >
    {children}
  </button>
);
