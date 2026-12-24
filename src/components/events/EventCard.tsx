import React from 'react';
import { EventItem } from '../../types';
import { dateParts, ownBanner, ticketPaper } from '../../utils/ticketLook';

interface EventCardProps {
  event: EventItem;
  onSelect: (event: EventItem) => void;
  onRegister: (event: EventItem) => void;
  isOrganizerView?: boolean;
}

const MODE_LABEL: Record<EventItem['eventMode'], string> = {
  IN_PERSON: 'In person',
  ONLINE: 'Online',
  HYBRID: 'In person and online',
};

export const EventCard: React.FC<EventCardProps> = ({
  event,
  onSelect,
  onRegister,
  isOrganizerView = false,
}) => {
  const paper = ticketPaper(event.id);
  const when = dateParts(event.date);
  const banner = ownBanner(event.banner);
  const isOpen = event.publishedStatus === 'REGISTRATION_OPEN';
  const seatsLeft = Math.max(0, (event.capacity || 0) - (event.registeredCount || 0));

  return (
    <article className="flex flex-col">
      <div className={`ticket-top ${paper} flex-1 flex flex-col overflow-hidden`}>
        {banner && <img src={banner} alt="" className="w-full h-36 object-cover" loading="lazy" />}
        <div className="p-5 flex-1 flex gap-4">
          {when && (
            <p className="shrink-0 w-14 text-center font-display font-bold leading-none">
              <span className="block text-base">{when.month}</span>
              <span className="block text-[42px] font-extrabold leading-[0.95] tabular-nums">{when.day}</span>
              <span className="block text-base">{when.weekday}</span>
            </p>
          )}
          <div className="min-w-0 flex-1">
            <h3 className="text-2xl font-extrabold leading-[1.1] break-words">
              <button onClick={() => onSelect(event)} className="text-left hover:underline underline-offset-4">
                {event.name}
              </button>
            </h3>
            <p className="mt-1.5 font-medium">
              {event.startTime}, {event.venue}
            </p>
            <p className="mt-2 text-[15px] leading-snug line-clamp-2">{event.description}</p>
            <p className="mt-2.5 text-sm">
              {event.category} · {MODE_LABEL[event.eventMode] ?? event.eventMode}
              {event.isTeamEvent && ' · Teams'}
            </p>
          </div>
        </div>
      </div>

      <div className={`ticket-stub ${paper} px-5 py-3.5 flex items-center justify-between gap-3`}>
        <p className="font-medium leading-tight tabular-nums">
          {isOrganizerView
            ? `${event.registeredCount} of ${event.capacity} booked`
            : seatsLeft > 0
              ? `${seatsLeft} seats left`
              : 'Full'}
        </p>
        {isOrganizerView ? (
          <button onClick={() => onSelect(event)} className="btn btn-primary">
            Open
          </button>
        ) : (
          <button onClick={() => onRegister(event)} disabled={!isOpen} className="btn btn-primary">
            {!isOpen ? 'Not open yet' : seatsLeft === 0 && event.waitlistEnabled ? 'Join waitlist' : 'Book a seat'}
          </button>
        )}
      </div>
    </article>
  );
};
