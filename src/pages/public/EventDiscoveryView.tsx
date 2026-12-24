import React, { useState, useEffect } from 'react';
import { Search } from 'lucide-react';
import { EventItem, Registration } from '../../types';
import { fetchPublicEvents } from '../../services/eventService';
import { describeFirestoreError } from '../../services/firestoreUtils';
import { EventCard } from '../../components/events/EventCard';
import { RegistrationModal } from '../../components/registration/RegistrationModal';
import { DigitalPassModal } from '../../components/registration/DigitalPassModal';
import { describeCertificateRule } from '../../components/events/CertificateFields';
import { PaymentModal } from '../../components/registration/PaymentModal';
import { hasPaymentStep } from '../../services/paymentService';
import { Modal } from '../../components/common/Modal';
import { EmptyState } from '../../components/common/EmptyState';
import { Mascot } from '../../components/mascot/Mascot';
import { dateParts, ownBanner, shortTime } from '../../utils/eventLook';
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

  // Soonest first, under a heading for each month.
  const months = new Map<string, EventItem[]>();
  for (const e of [...filteredEvents].sort((a, b) => a.date.localeCompare(b.date))) {
    const month = dateParts(e.date)?.month ?? 'Date to be announced';
    months.set(month, [...(months.get(month) ?? []), e]);
  }

  return (
    <div className="page-in w-full max-w-4xl mx-auto px-4 sm:px-6 pb-12">
      <div className="flex items-center justify-between gap-4 pt-3 sm:pt-6">
        <h1 className="text-[28px] sm:text-4xl font-semibold tracking-tight">What's on</h1>
        <Mascot live className="w-28 sm:w-40 shrink-0" />
      </div>

      <div className="relative mt-1">
        <Search className="w-5 h-5 text-soft absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
        <input
          type="search"
          aria-label="Search events"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder="Search events or places"
          className="field pl-10"
        />
      </div>

      {categories.length > 1 && (
        <div className="mt-2 flex gap-5 overflow-x-auto border-b border-line [scrollbar-width:none]">
          {['ALL', ...categories].map((c) => (
            <button
              key={c}
              onClick={() => setCategoryFilter(c)}
              aria-pressed={categoryFilter === c}
              className={`shrink-0 min-h-11 border-b-2 -mb-px transition-colors ${
                categoryFilter === c ? 'border-brand text-ink font-semibold' : 'border-transparent text-soft hover:text-ink'
              }`}
            >
              {c === 'ALL' ? 'All' : c}
            </button>
          ))}
        </div>
      )}

      {loading ? (
        <EmptyState title="Loading events…" />
      ) : loadError ? (
        <div className="py-16 text-center text-bad" role="alert">Events could not be loaded. {loadError}</div>
      ) : filteredEvents.length === 0 ? (
        events.length === 0 ? (
          <EmptyState title="No events yet" description="Check back soon." />
        ) : (
          <EmptyState title="Nothing matches" description="Try another word or category." />
        )
      ) : (
        <div key={categoryFilter} className="page-in">
          {[...months].map(([month, monthEvents]) => (
            <section key={month} className="mt-7">
              <h2 className="text-[15px] font-semibold text-soft">{month}</h2>
              <ul className="mt-1 divide-y divide-line">
                {monthEvents.map((evt) => (
                  <EventCard key={evt.id} event={evt} onSelect={setViewingEvent} onRegister={setRegisteringEvent} />
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}

      {/* EVENT DETAIL MODAL */}
      {viewingEvent && (
        <Modal
          isOpen={!!viewingEvent}
          onClose={() => setViewingEvent(null)}
          title={viewingEvent.name}
          subtitle={`By ${viewingEvent.organizationName}`}
          maxWidth="lg"
        >
          {ownBanner(viewingEvent.banner) && (
            <img src={viewingEvent.banner} alt="" className="mb-4 h-44 w-full object-cover rounded-xl" />
          )}
          <p className="leading-relaxed whitespace-pre-line">{viewingEvent.description}</p>

          <dl className="mt-5 divide-y divide-line border-y border-line [&>div]:flex [&>div]:gap-4 [&>div]:py-3 [&_dt]:w-24 [&_dt]:shrink-0 [&_dt]:text-soft [&_dd]:min-w-0">
            <div>
              <dt>When</dt>
              <dd>
                {formatDate(viewingEvent.date)}
                <br />
                {shortTime(viewingEvent.startTime)} to {shortTime(viewingEvent.endTime)}
              </dd>
            </div>
            <div>
              <dt>Where</dt>
              <dd>
                {viewingEvent.venue}
                {viewingEvent.location && `, ${viewingEvent.location}`}
                {viewingEvent.eventMode !== 'IN_PERSON' && (viewingEvent.eventMode === 'ONLINE' ? ' (online)' : ' (also online)')}
              </dd>
            </div>
            <div>
              <dt>Seats</dt>
              <dd className="tabular-nums">
                {viewingEvent.registeredCount} of {viewingEvent.capacity} booked
              </dd>
            </div>
            {viewingEvent.certificateSettings?.enabled && (
              <div>
                <dt>Certificate</dt>
                <dd>For people with {describeCertificateRule(viewingEvent.certificateSettings)}</dd>
              </div>
            )}
          </dl>

          <button
            onClick={() => {
              const toReg = viewingEvent;
              setViewingEvent(null);
              setRegisteringEvent(toReg);
            }}
            disabled={viewingEvent.publishedStatus !== 'REGISTRATION_OPEN'}
            className="btn btn-primary w-full mt-5"
          >
            {viewingEvent.publishedStatus === 'REGISTRATION_OPEN' ? 'Book a seat' : 'Registration not open'}
          </button>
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

      {/* PAYMENT, for a priced ticket */}
      {issuedPass && hasPaymentStep(issuedPass.reg) && (
        <PaymentModal
          onClose={() => setIssuedPass(null)}
          onSubmitted={(reg) => setIssuedPass({ ...issuedPass, reg })}
          registration={issuedPass.reg}
          event={issuedPass.event}
        />
      )}

      {/* DIGITAL PASS MODAL (Shown immediately upon registration) */}
      {issuedPass && !hasPaymentStep(issuedPass.reg) && (
        <DigitalPassModal
          justBooked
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
