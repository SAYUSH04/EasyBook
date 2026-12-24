import React from 'react';
import { getStatusColor } from '../../utils/formatters';

interface BadgeProps {
  status: string;
  label?: string;
  size?: 'sm' | 'md';
}

/** NOT_CHECKED_IN reads as "Not checked in". */
const sentence = (status: string) => {
  const words = status.replace(/_/g, ' ').toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
};

export const Badge: React.FC<BadgeProps> = ({ status, label, size = 'sm' }) => {
  const colors = getStatusColor(status);
  const displayLabel = label || sentence(status);

  return (
    <span
      className={`inline-flex items-center font-semibold rounded-full whitespace-nowrap ${colors.bg} ${colors.text} ${
        size === 'sm' ? 'px-2.5 py-0.5 text-sm' : 'px-3 py-1 text-[15px]'
      }`}
    >
      {displayLabel}
    </span>
  );
};
