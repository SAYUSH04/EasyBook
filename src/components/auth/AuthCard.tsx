import React from 'react';
import { Layers } from 'lucide-react';

interface AuthCardProps {
  title: string;
  subtitle?: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
}

export const AuthCard: React.FC<AuthCardProps> = ({ title, subtitle, children, footer }) => (
  <div className="flex-1 flex items-start sm:items-center justify-center px-4 py-12 sm:py-20">
    <div className="w-full max-w-md">
      <div className="flex items-center gap-2.5 mb-6 justify-center">
        <div className="w-10 h-10 rounded-lg bg-emerald-500/10 border border-emerald-500/30 flex items-center justify-center text-emerald-400">
          <Layers className="w-5 h-5" />
        </div>
        <span className="font-bold text-lg tracking-tight text-white">EasyBook</span>
      </div>
      <div className="bg-slate-900/70 border border-slate-800 rounded-2xl p-6 sm:p-8 shadow-2xl">
        <h1 className="text-xl font-bold text-white">{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-slate-400">{subtitle}</p>}
        <div className="mt-6">{children}</div>
      </div>
      {footer && <div className="mt-6 text-center text-sm text-slate-400">{footer}</div>}
    </div>
  </div>
);

interface FieldProps extends React.InputHTMLAttributes<HTMLInputElement> {
  label: string;
  hint?: string;
}

export const AuthField: React.FC<FieldProps> = ({ label, hint, id, ...rest }) => (
  <label htmlFor={id} className="block">
    <span className="block text-xs font-medium text-slate-300 mb-1.5">{label}</span>
    <input
      id={id}
      {...rest}
      className="w-full px-3 py-2.5 text-sm bg-slate-950 border border-slate-800 rounded-lg text-white placeholder-slate-600 focus:outline-none focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500/40 disabled:opacity-60"
    />
    {hint && <span className="block mt-1 text-[11px] text-slate-500">{hint}</span>}
  </label>
);

export const AuthError: React.FC<{ message: string | null }> = ({ message }) =>
  message ? (
    <div role="alert" className="px-3 py-2.5 text-sm text-red-300 bg-red-950/40 border border-red-900/60 rounded-lg">
      {message}
    </div>
  ) : null;

export const AuthSubmit: React.FC<{ busy: boolean; children: React.ReactNode }> = ({ busy, children }) => (
  <button
    type="submit"
    disabled={busy}
    className="w-full px-4 py-2.5 text-sm font-semibold text-slate-950 bg-emerald-400 hover:bg-emerald-300 disabled:opacity-60 disabled:cursor-not-allowed rounded-lg transition-colors"
  >
    {children}
  </button>
);
