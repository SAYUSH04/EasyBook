import React from 'react';
import { getStatusColor, sentenceCase } from '../../utils/formatters';

interface BadgeProps {
  status: string;
  label?: string;
  size?: 'sm' | 'md';
}

export const Badge: React.FC<BadgeProps> = ({ status, label, size = 'sm' }) => {
  const colors = getStatusColor(status);
  const displayLabel = label || sentenceCase(status);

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
