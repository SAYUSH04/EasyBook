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
      <div className="mx-auto w-12 h-12 rounded-xl bg-warn-soft border border-warn-line flex items-center justify-center text-warn">
        <ShieldAlert className="w-6 h-6" />
      </div>
      <h1 className="text-xl font-bold text-ink">{title}</h1>
      <p className="text-sm text-soft">{message}</p>
      <div className="flex items-center justify-center gap-3 pt-2">
        {onAction && actionLabel && (
          <button
            onClick={onAction}
            className="px-4 py-2 text-sm font-semibold text-white bg-brand hover:bg-brand-deep rounded-xl"
          >
            {actionLabel}
          </button>
        )}
        <Link to="/events" className="px-4 py-2 text-sm font-medium text-ink bg-white border border-line hover:border-line rounded-xl">
          Back to events
        </Link>
      </div>
    </div>
  </div>
);
