import React from 'react';
import { dateParts } from '../../utils/eventLook';

/** The day and weekday at the start of an event or pass row. */
export const DateColumn: React.FC<{ date?: string }> = ({ date }) => {
  const when = dateParts(date);
  return (
    <p className="w-11 shrink-0 text-center leading-none">
      <span className="block text-2xl font-semibold tabular-nums">{when?.day ?? '–'}</span>
      <span className="block mt-1 text-sm text-soft">{when?.weekday}</span>
    </p>
  );
};
