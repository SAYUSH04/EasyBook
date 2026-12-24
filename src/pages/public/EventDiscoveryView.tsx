import React, { useState, useEffect } from 'react';
import { Award, Search } from 'lucide-react';
import { EventItem, Registration } from '../../types';
import { fetchPublicEvents } from '../../services/eventService';
import { describeFirestoreError } from '../../services/firestoreUtils';
import { EventCard } from '../../components/events/EventCard';
import { RegistrationModal } from '../../components/registration/RegistrationModal';
import { DigitalPassModal } from '../../components/registration/DigitalPassModal';
import { Modal } from '../../components/common/Modal';
import { Badge } from '../../components/common/Badge';
import { EmptyState } from '../../components/common/EmptyState';
import { Mascot } from '../../components/mascot/Mascot';
import { ownBanner, ticketPaper } from '../../utils/ticketLook';
import { formatDate } from '../../utils/formatters';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';

interface EventDiscoveryViewProps {
  onOpenWorkspace: () => void;
  onOpenPasses: () => void;
  onOpenCreateWizard: () => void;
}

export const EventDiscoveryView: React.FC<EventDiscoveryViewProps> = ({
  onOpenWorkspace,
  onOpenPasses,
  onOpenCreateWizard,
}) => {
  const [events, setEvents] = useState<EventItem[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [loadError, setLoadError] = useState<string>('');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [categoryFilter, setCategoryFilter] = useState<string>('ALL');

  // Selected event for registration
  const [registeringEvent, setRegisteringEventState] = useState<EventItem | null>(null);
  const { currentUser } = useAuth();
  const navigate = useNavigate();

  // Booking needs an account: send signed-out visitors to sign in first.
  const setRegisteringEvent = (evt: EventItem | null) => {
    if (evt && !currentUser) {
      navigate('/login', { state: { from: '/events' } });
      return;
    }
    setRegisteringEventState(evt);
  };
  // Selected event for detail view
  const [viewingEvent, setViewingEvent] = useState<EventItem | null>(null);

  // Recently issued pass to display after registration
  const [issuedPass, setIssuedPass] = useState<{
    reg: Registration;
    event: EventItem;
  } | null>(null);

  useEffect(() => {
    fetchPublicEvents()
      .then(setEvents)
      .catch((err) => setLoadError(describeFirestoreError(err)))
      .finally(() => setLoading(false));
  }, []);

  const categories = Array.from(new Set(events.map((e) => e.category)));

  const filteredEvents = events.filter((e) => {
    const matchesQuery =
      e.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
      e.venue.toLowerCase().includes(searchQuery.toLowerCase()) ||
      e.description.toLowerCase().includes(searchQuery.toLowerCase());
    const matchesCategory = categoryFilter === 'ALL' || e.category === categoryFilter;
    return matchesQuery && matchesCategory;
  });

  return (
    <div className="pb-12">
      <section className="bg-sun overflow-hidden">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 pt-3 sm:pt-6 flex items-end justify-between gap-2">
          <div className="pb-6 sm:pb-12 max-w-xl">
            <h1 className="text-[40px] sm:text-6xl font-extrabold leading-[0.98] text-balance">Find something to do.</h1>
            <p className="mt-2 text-lg sm:text-xl leading-snug">Book a seat, show your pass at the door.</p>
          </div>
          <Mascot className="w-36 sm:w-64 shrink-0 -mb-1" />
        </div>
      </section>

      <section className="max-w-6xl mx-auto px-4 sm:px-6 pt-5">
        <div className="flex flex-col sm:flex-row sm:items-center gap-3 mb-5">
          <div className="relative w-full sm:w-80 shrink-0">
            <Search className="w-5 h-5 text-soft absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              aria-label="Search events"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search events or places"
              className="field pl-11"
            />
          </div>

          <div className="flex items-center gap-2 overflow-x-auto -mx-4 px-4 sm:mx-0 sm:px-0 py-0.5 [scrollbar-width:none]">
            {['ALL', ...categories].map((c) => (
              <button
                key={c}
                onClick={() => setCategoryFilter(c)}
                aria-pressed={categoryFilter === c}
                className={`px-4 min-h-11 rounded-full font-medium shrink-0 transition-colors ${
                  categoryFilter === c ? 'bg-brand text-white' : 'bg-tint text-ink hover:bg-line'
                }`}
              >
                {c === 'ALL' ? 'All' : c}
              </button>
            ))}
          </div>
        </div>

        {loading ? (
          <EmptyState pose="sleep" title="Loading events…" />
        ) : loadError ? (
          <div className="py-16 text-center text-bad" role="alert">Events could not be loaded. {loadError}</div>
        ) : filteredEvents.length === 0 ? (
          events.length === 0 ? (
            <EmptyState title="No events yet" description="Check back soon." />
          ) : (
            <EmptyState title="Nothing matches" description="Try another word or category." />
          )
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
            {filteredEvents.map((evt) => (
              <EventCard
                key={evt.id}
                event={evt}
                onSelect={(selected) => setViewingEvent(selected)}
                onRegister={(selected) => setRegisteringEvent(selected)}
              />
            ))}
          </div>
        )}
      </section>

      {/* EVENT DETAIL MODAL */}
      {viewingEvent && (
        <Modal
          isOpen={!!viewingEvent}
          onClose={() => setViewingEvent(null)}
          title={viewingEvent.name}
          subtitle={`By ${viewingEvent.organizationName}`}
          maxWidth="2xl"
        >
          <div className="space-y-5">
            {ownBanner(viewingEvent.banner) && (
              <img src={viewingEvent.banner} alt="" className="h-48 w-full object-cover rounded-2xl" />
            )}

            <dl className={`${ticketPaper(viewingEvent.id)} rounded-2xl p-5 grid grid-cols-2 gap-4`}>
              <div>
                <dt className="text-sm">When</dt>
                <dd className="font-display font-bold text-xl leading-tight">{formatDate(viewingEvent.date)}</dd>
                <dd>
                  {viewingEvent.startTime} to {viewingEvent.endTime}
                </dd>
              </div>
              <div>
                <dt className="text-sm">Where</dt>
                <dd className="font-display font-bold text-xl leading-tight">{viewingEvent.venue}</dd>
                <dd>{viewingEvent.location}</dd>
              </div>
            </dl>

            <p className="text-lg leading-relaxed whitespace-pre-line">{viewingEvent.description}</p>

            <div className="flex flex-wrap items-center gap-2">
              <Badge status={viewingEvent.publishedStatus} size="md" />
              <Badge status={viewingEvent.eventMode} size="md" />
              <span className="text-soft tabular-nums">
                {viewingEvent.registeredCount} of {viewingEvent.capacity} seats booked
              </span>
            </div>

            {viewingEvent.certificateSettings?.enabled && (
              <p className="flex items-start gap-2.5">
                <Award className="w-6 h-6 shrink-0 text-brand" />
                Attend enough of the sessions and you can get a certificate.
              </p>
            )}

            <button
              onClick={() => {
                const toReg = viewingEvent;
                setViewingEvent(null);
                setRegisteringEvent(toReg);
              }}
              disabled={viewingEvent.publishedStatus !== 'REGISTRATION_OPEN'}
              className="btn btn-primary w-full min-h-13 text-lg"
            >
              {viewingEvent.publishedStatus === 'REGISTRATION_OPEN' ? 'Book a seat' : 'Registration not open'}
            </button>
          </div>
        </Modal>
      )}

      {/* REGISTRATION MODAL */}
      {registeringEvent && (
        <RegistrationModal
          isOpen={!!registeringEvent}
          onClose={() => setRegisteringEvent(null)}
          event={registeringEvent}
          onSuccess={(reg) => {
            setIssuedPass({ reg, event: registeringEvent });
            // Refresh list count
            fetchPublicEvents().then(setEvents).catch(console.error);
          }}
        />
      )}

      {/* DIGITAL PASS MODAL (Shown immediately upon registration) */}
      {issuedPass && (
        <DigitalPassModal
          isOpen={!!issuedPass}
          onClose={() => setIssuedPass(null)}
          registration={issuedPass.reg}
          event={issuedPass.event}
          onOpenCertificate={onOpenPasses}
        />
      )}
    </div>
  );
};
