import React from 'react';
import { EventItem } from '../../types';
import { shortTime } from '../../utils/eventLook';
import { DateColumn } from '../common/DateColumn';

interface EventCardProps {
  event: EventItem;
  onSelect: (event: EventItem) => void;
  onRegister: (event: EventItem) => void;
}

/** One event in the list. The whole row opens the details; the button books. */
export const EventCard: React.FC<EventCardProps> = ({ event, onSelect, onRegister }) => {
  const isOpen = event.publishedStatus === 'REGISTRATION_OPEN';
  const seatsLeft = Math.max(0, (event.capacity || 0) - (event.registeredCount || 0));
  const isFull = seatsLeft === 0;

  return (
    <li className="relative flex items-center gap-3.5 sm:gap-5 py-4 transition-colors active:bg-wash">
      <DateColumn date={event.date} />
      <div className="min-w-0 flex-1">
        <h3 className="text-[17px] font-semibold leading-snug break-words">
          <button onClick={() => onSelect(event)} className="text-left hover:underline underline-offset-4 after:absolute after:inset-0">
            {event.name}
          </button>
        </h3>
        <p className="text-[15px] text-soft leading-snug">
          {shortTime(event.startTime)} · {event.venue}
        </p>
        <p className={`mt-0.5 text-sm ${!isFull && seatsLeft <= 10 ? 'text-warn' : 'text-soft'}`}>
          {isFull ? 'Full' : `${seatsLeft} seat${seatsLeft === 1 ? '' : 's'} left`}
          {event.isTeamEvent && ' · Teams'}
        </p>
      </div>
      {isOpen ? (
        <button
          onClick={() => onRegister(event)}
          aria-label={`${isFull && event.waitlistEnabled ? 'Join waitlist for' : 'Book'} ${event.name}`}
          className="btn btn-soft relative shrink-0"
        >
          {isFull && event.waitlistEnabled ? 'Waitlist' : 'Book'}
        </button>
      ) : (
        <span className="shrink-0 text-sm text-soft">Not open</span>
      )}
    </li>
  );
};
