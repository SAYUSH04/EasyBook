import React from 'react';
import { Mascot } from '../mascot/Mascot';

interface EmptyStateProps {
  title: string;
  description?: string;
  actionLabel?: string;
  onAction?: () => void;
  pose?: React.ComponentProps<typeof Mascot>['pose'];
}

export const EmptyState: React.FC<EmptyStateProps> = ({ title, description, actionLabel, onAction, pose = 'search' }) => (
  <div className="flex flex-col items-center py-10 px-4 text-center">
    <Mascot pose={pose} className="w-44" />
    <h2 className="mt-3 text-2xl font-extrabold leading-tight">{title}</h2>
    {description && <p className="max-w-sm mt-1 text-soft">{description}</p>}
    {actionLabel && onAction && (
      <button onClick={onAction} className="btn btn-primary mt-5">
        {actionLabel}
      </button>
    )}
  </div>
);
