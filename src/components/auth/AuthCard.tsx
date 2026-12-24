import React from 'react';
import { Mascot } from '../mascot/Mascot';

interface AuthCardProps {
  title: string;
  subtitle?: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
}

export const AuthCard: React.FC<AuthCardProps> = ({ title, subtitle, children, footer }) => (
  <div className="page-in flex-1 flex items-start sm:items-center justify-center px-4 pt-4 pb-12 sm:py-12">
    <div className="w-full max-w-sm">
      <Mascot live className="w-40 mx-auto" />
      <div>
        <h1 className="text-2xl font-semibold leading-tight text-center">{title}</h1>
        {subtitle && <p className="mt-1 text-soft text-center">{subtitle}</p>}
        <div className="mt-5">{children}</div>
      </div>
      {footer && <div className="mt-5 text-center text-soft [&_a]:text-brand [&_a]:font-semibold">{footer}</div>}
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
