import React from 'react';
import { Link } from 'react-router-dom';
import { ShieldAlert } from 'lucide-react';

interface AccessDeniedViewProps {
  title: string;
  message: string;
  actionLabel?: string;
  onAction?: () => void;
}

export const AccessDeniedView: React.FC<AccessDeniedViewProps> = ({ title, message, actionLabel, onAction }) => (
  <div className="flex-1 flex items-center justify-center px-4 py-24">
    <div className="max-w-md text-center space-y-4">
      <div className="mx-auto w-12 h-12 rounded-xl bg-amber-500/10 border border-amber-500/30 flex items-center justify-center text-amber-400">
        <ShieldAlert className="w-6 h-6" />
      </div>
      <h1 className="text-xl font-bold text-white">{title}</h1>
      <p className="text-sm text-slate-400">{message}</p>
      <div className="flex items-center justify-center gap-3 pt-2">
        {onAction && actionLabel && (
          <button
            onClick={onAction}
            className="px-4 py-2 text-sm font-semibold text-slate-950 bg-emerald-400 hover:bg-emerald-300 rounded-lg"
          >
            {actionLabel}
          </button>
        )}
        <Link to="/events" className="px-4 py-2 text-sm font-medium text-slate-300 bg-slate-900 border border-slate-800 hover:border-slate-700 rounded-lg">
          Back to events
        </Link>
      </div>
    </div>
  </div>
);
