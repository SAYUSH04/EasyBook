import React from 'react';
import { Link } from 'react-router-dom';
import { Mascot } from '../../components/mascot/Mascot';

interface AccessDeniedViewProps {
  title: string;
  message: string;
  actionLabel?: string;
  onAction?: () => void;
}

export const AccessDeniedView: React.FC<AccessDeniedViewProps> = ({ title, message, actionLabel, onAction }) => (
  <div className="page-in flex-1 flex items-center justify-center px-4 py-12">
    <div className="max-w-md text-center">
      <Mascot pose="sleep" className="w-36 mx-auto" />
      <h1 className="mt-3 text-xl font-semibold">{title}</h1>
      <p className="mt-1 text-soft">{message}</p>
      <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
        {onAction && actionLabel && (
          <button onClick={onAction} className="btn btn-primary">
            {actionLabel}
          </button>
        )}
        <Link to="/events" className="btn btn-quiet">
          Back to events
        </Link>
      </div>
    </div>
  </div>
);
