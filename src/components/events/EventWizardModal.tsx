import React, { useState } from 'react';
import { AlertTriangle, CheckCircle2, Plus, Trash2 } from 'lucide-react';
import { Modal } from '../common/Modal';
import { CertificateFields, certificateSettingsError } from './CertificateFields';
import { CertificateSettings, EventItem, TicketType } from '../../types';
import { changeEventStatus, createEvent } from '../../services/eventService';
import { createTicket } from '../../services/bookingService';
import { createAttendanceBlock } from '../../services/attendanceService';
import { isValidUpiId, savePaymentSettings } from '../../services/paymentService';
import { describeFirestoreError } from '../../services/firestoreUtils';
import { useAuth } from '../../context/AuthContext';
import { formatCurrency, formatDate } from '../../utils/formatters';

interface EventWizardModalProps {
  isOpen: boolean;
  onClose: () => void;
  onEventCreated: (event: EventItem) => void;
}

/** Local calendar date `days` from today, as the date input expects it. */
function daysFromNow(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

const STEPS = ['Basics', 'Date and place', 'Registration', 'Ticket', 'Sessions', 'Certificates', 'Review'];

export const EventWizardModal: React.FC<EventWizardModalProps> = ({
  isOpen,
  onClose,
  onEventCreated,
}) => {
  const [errorMsg, setErrorMsg] = useState<string>('');
  const { currentUser, currentOrg } = useAuth();
  const [currentStep, setCurrentStep] = useState<number>(1);
  const [submitting, setSubmitting] = useState<boolean>(false);

  // Form State
  const [name, setName] = useState('');
  const [organizerName, setOrganizerName] = useState(currentOrg?.name || '');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState('Hackathon & Competitions');
  const [banner, setBanner] = useState(
    'https://images.unsplash.com/photo-1531482615713-2afd69097998?auto=format&fit=crop&w=1600&q=80'
  );

  const [date, setDate] = useState(() => daysFromNow(7));
  const [startTime, setStartTime] = useState('09:00 AM');
  const [endTime, setEndTime] = useState('06:00 PM');
  const [timezone, setTimezone] = useState('Asia/Kolkata (IST)');
  const [venue, setVenue] = useState('');
  const [location, setLocation] = useState('');
  const [eventMode, setEventMode] = useState<'IN_PERSON' | 'ONLINE' | 'HYBRID'>('IN_PERSON');

  const [capacity, setCapacity] = useState<number>(200);
  const [registrationDeadline, setRegistrationDeadline] = useState(() => `${daysFromNow(6)}T23:59`);
  const [approvalRequired, setApprovalRequired] = useState(true);
  const [waitlistEnabled, setWaitlistEnabled] = useState(true);
  const [isTeamEvent, setIsTeamEvent] = useState(false);
  const [minTeamSize, setMinTeamSize] = useState(2);
  const [maxTeamSize, setMaxTeamSize] = useState(4);

  // Tickets
  const [ticketName, setTicketName] = useState('General Admission');
  const [ticketPrice, setTicketPrice] = useState<number>(0); 
  const [ticketCapacity, setTicketCapacity] = useState<number>(200);

  const [upiId, setUpiId] = useState('');
  const [payeeName, setPayeeName] = useState(currentOrg?.name || currentUser?.name || '');
  const upiReady = isValidUpiId(upiId) && !!payeeName.trim();

  // Attendance Blocks
  const [blocks, setBlocks] = useState<Array<{ title: string; startTime: string; endTime: string }>>([
    { title: 'Morning session', startTime: '09:00 AM', endTime: '10:30 AM' },
    { title: 'Midday session', startTime: '11:30 AM', endTime: '02:00 PM' },
    { title: 'Afternoon session', startTime: '03:00 PM', endTime: '05:30 PM' },
  ]);

  // Certificate Settings
  const [certificate, setCertificate] = useState<CertificateSettings>({
    enabled: true,
    title: 'Certificate',
    type: 'COMPLETION',
    issuerName: currentUser?.name || '',
    issuerDesignation: '',
    organizationName: '',
    criteria: { rule: 'MIN_SESSIONS', minSessions: 2 },
  });

  const addBlock = () => {
    setBlocks([
      ...blocks,
      {
        title: `Session ${blocks.length + 1}`,
        startTime: '02:00 PM',
        endTime: '04:00 PM',
      },
    ]);
  };

  const removeBlock = (idx: number) => {
    const next = blocks.filter((_, i) => i !== idx);
    setBlocks(next);
    // Never ask for more sessions than the event still has.
    setCertificate((c) =>
      c.criteria.minSessions && c.criteria.minSessions > next.length
        ? { ...c, criteria: { ...c.criteria, minSessions: next.length } }
        : c
    );
  };

  const updateBlock = (idx: number, field: string, val: string) => {
    const next = [...blocks];
    next[idx] = { ...next[idx], [field]: val };
    setBlocks(next);
  };

  // Readiness Checklist checks
  const checks = [
    { label: 'Name, organizer and description', valid: !!name && !!organizerName.trim() && !!description },
    { label: 'Banner image', valid: !!banner },
    { label: 'Date and venue', valid: !!date && !!venue },
    { label: 'Number of seats', valid: capacity > 0 },
    { label: 'Ticket', valid: !!ticketName && ticketCapacity > 0 },
    { label: 'UPI ID for the paid ticket', valid: !(ticketPrice > 0) || upiReady },
    { label: 'At least one session', valid: blocks.length >= 1 },
    { label: 'Certificate rule', valid: !certificateSettingsError(certificate, blocks.length) },
  ];

  const allPassed = checks.every((c) => c.valid);

  const handleFinish = async (publishImmediately: boolean) => {
    if (!name) return;
    setSubmitting(true);
    setErrorMsg('');
    try {
      const slug = name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/(^-|-$)+/g, '');

      const newEvt = await createEvent({
        organizerId: currentUser?.id || '',
        organizationId: currentOrg?.id,
        organizationName: organizerName.trim(),
        name,
        slug,
        description,
        banner,
        category,
        date,
        startTime,
        endTime,
        timezone,
        venue,
        location,
        eventMode,
        capacity,
        // Goes live below, once its ticket and sessions exist.
        publishedStatus: 'DRAFT',
        isTeamEvent,
        minTeamSize: isTeamEvent ? minTeamSize : undefined,
        maxTeamSize: isTeamEvent ? maxTeamSize : undefined,
        registrationDeadline,
        approvalRequired,
        waitlistEnabled,
        // The registration form already asks for name, contact, department and college.
        customFormFields: [],
        certificateSettings: { ...certificate, organizationName: organizerName.trim() },
        attendanceSettings: {
          allowReentry: true,
          strictBlockTiming: false,
          allowManualOverride: true,
        },
      });

      // Create Initial Ticket
      await createTicket({
        eventId: newEvt.id,
        name: ticketName,
        description: 'Entry to the event',
        price: ticketPrice,
        capacity: ticketCapacity,
        saleStart: new Date().toISOString(),
        saleEnd: registrationDeadline,
        active: true,
      });

      if (ticketPrice > 0 && upiReady) await savePaymentSettings(newEvt.id, upiId, payeeName);

      // Create Attendance Blocks
      for (const b of blocks) {
        await createAttendanceBlock(
          newEvt.id,
          b.title,
          b.startTime,
          b.endTime,
          {
            id: currentUser?.id || '',
            name: currentUser?.name || '',
            role: 'ORGANIZER',
          }
        );
      }

      if (publishImmediately) await changeEventStatus(newEvt.id, 'REGISTRATION_OPEN');

      onEventCreated(newEvt);
      onClose();
    } catch (e) {
      console.error(e);
      setErrorMsg(`The event was not fully saved. ${describeFirestoreError(e)}`);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="New event"
      subtitle={`Step ${currentStep} of 7: ${STEPS[currentStep - 1]}`}
      maxWidth="2xl"
    >
      {errorMsg && (
        <div className="mb-4 p-3 bg-bad-soft rounded-[10px] text-bad">{errorMsg}</div>
      )}

      <div className="flex gap-1.5 mb-3">
        {STEPS.map((label, i) => (
          <button
            key={label}
            type="button"
            onClick={() => setCurrentStep(i + 1)}
            aria-label={`Step ${i + 1}: ${label}`}
            aria-current={currentStep === i + 1 ? 'step' : undefined}
            title={label}
            className="group flex-1 h-8 flex items-center"
          >
            <span
              className={`block w-full h-1 rounded-full transition-colors ${
                i < currentStep ? 'bg-brand' : 'bg-line group-hover:bg-brand-line'
              }`}
            />
          </button>
        ))}
      </div>

      {/* STEP 1: BASICS */}
      {currentStep === 1 && (
        <div className="space-y-4">
          <div>
            <label htmlFor="wizard-f1" className="block font-medium mb-1">
              Event name
            </label>
            <input
              id="wizard-f1"
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="field"
              placeholder="Spring tech meetup"
            />
          </div>

          <div>
            <label htmlFor="organizer-name" className="block font-medium mb-1">
              Organizer name
            </label>
            <input
              id="organizer-name"
              type="text"
              value={organizerName}
              onChange={(e) => setOrganizerName(e.target.value)}
              className="field"
              placeholder="Your club, college or company. Shown on passes and certificates."
            />
          </div>

          <div>
            <label htmlFor="wizard-f2" className="block font-medium mb-1">Category</label>
            <select
              id="wizard-f2"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="field"
            >
              <option value="Hackathon & Competitions">Hackathon & Competitions</option>
              <option value="Engineering & Tech Conference">Engineering & Tech Conference</option>
              <option value="Workshop & Hands-On Lab">Workshop & Hands-On Lab</option>
              <option value="Research & AI">Research & AI</option>
              <option value="Cultural & Fest">Cultural & Fest</option>
            </select>
          </div>

          <div>
            <label htmlFor="wizard-f3" className="block font-medium mb-1">Description</label>
            <textarea
              id="wizard-f3"
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="field"
            />
          </div>

          <div>
            <label htmlFor="wizard-f4" className="block font-medium mb-1">Banner image link</label>
            <input
              id="wizard-f4"
              type="text"
              value={banner}
              onChange={(e) => setBanner(e.target.value)}
              className="field"
            />
            {banner && (
              <img
                src={banner}
                alt="preview"
                className="mt-2 w-full h-28 object-cover rounded-[10px]"
              />
            )}
          </div>
        </div>
      )}

      {/* STEP 2: SCHEDULE & LOCATION */}
      {currentStep === 2 && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="wizard-f5" className="block font-medium mb-1">Date</label>
              <input
                id="wizard-f5"
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="field"
              />
            </div>
            <div>
              <label htmlFor="wizard-f6" className="block font-medium mb-1">Where people join</label>
              <select
                id="wizard-f6"
                value={eventMode}
                onChange={(e) => setEventMode(e.target.value as any)}
                className="field"
              >
                <option value="IN_PERSON">In person</option>
                <option value="HYBRID">Hybrid</option>
                <option value="ONLINE">Online</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="wizard-f7" className="block font-medium mb-1">Starts</label>
              <input
                id="wizard-f7"
                type="text"
                value={startTime}
                onChange={(e) => setStartTime(e.target.value)}
                className="field"
              />
            </div>
            <div>
              <label htmlFor="wizard-f8" className="block font-medium mb-1">Ends</label>
              <input
                id="wizard-f8"
                type="text"
                value={endTime}
                onChange={(e) => setEndTime(e.target.value)}
                className="field"
              />
            </div>
          </div>

          <div>
            <label htmlFor="wizard-f9" className="block font-medium mb-1">Venue</label>
            <input
              id="wizard-f9"
              type="text"
              value={venue}
              onChange={(e) => setVenue(e.target.value)}
              className="field"
              placeholder="Main hall, Block B"
            />
          </div>

          <div>
            <label htmlFor="wizard-f10" className="block font-medium mb-1">City</label>
            <input
              id="wizard-f10"
              type="text"
              value={location}
              onChange={(e) => setLocation(e.target.value)}
              className="field"
            />
          </div>
        </div>
      )}

      {/* STEP 3: REGISTRATION CONFIGURATION */}
      {currentStep === 3 && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="wizard-f11" className="block font-medium mb-1">Total seats</label>
              <input
                id="wizard-f11"
                type="number"
                value={capacity}
                onChange={(e) => setCapacity(Number(e.target.value))}
                className="field"
              />
            </div>
            <div>
              <label htmlFor="wizard-f12" className="block font-medium mb-1">Registration closes</label>
              <input
                id="wizard-f12"
                type="datetime-local"
                value={registrationDeadline}
                onChange={(e) => setRegistrationDeadline(e.target.value)}
                className="field"
              />
            </div>
          </div>

          <div className="divide-y divide-line border-y border-line">
            <label className="py-3 flex items-start gap-3 cursor-pointer">
              <input
                type="checkbox"
                checked={approvalRequired}
                onChange={(e) => setApprovalRequired(e.target.checked)}
                className="w-5 h-5 mt-0.5 accent-brand shrink-0"
              />
              <span>
                <span className="block font-medium">Approve each person yourself</span>
                <span className="block text-soft">Their seat waits until you approve it.</span>
              </span>
            </label>
            <label className="py-3 flex items-start gap-3 cursor-pointer">
              <input
                type="checkbox"
                checked={waitlistEnabled}
                onChange={(e) => setWaitlistEnabled(e.target.checked)}
                className="w-5 h-5 mt-0.5 accent-brand shrink-0"
              />
              <span>
                <span className="block font-medium">Waitlist</span>
                <span className="block text-soft">When the event is full, people can queue for a seat.</span>
              </span>
            </label>
            <label className="py-3 flex items-start gap-3 cursor-pointer">
              <input
                type="checkbox"
                checked={isTeamEvent}
                onChange={(e) => setIsTeamEvent(e.target.checked)}
                className="w-5 h-5 mt-0.5 accent-brand shrink-0"
              />
              <span>
                <span className="block font-medium">People register as teams</span>
                <span className="block text-soft">One person books for the whole team.</span>
              </span>
            </label>
          </div>

          {isTeamEvent && (
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="wizard-min-team" className="block font-medium mb-1">Smallest team</label>
                <input
                  id="wizard-min-team"
                  type="number"
                  min={1}
                  value={minTeamSize}
                  onChange={(e) => setMinTeamSize(Number(e.target.value))}
                  className="field"
                />
              </div>
              <div>
                <label htmlFor="wizard-max-team" className="block font-medium mb-1">Largest team</label>
                <input
                  id="wizard-max-team"
                  type="number"
                  min={minTeamSize}
                  value={maxTeamSize}
                  onChange={(e) => setMaxTeamSize(Number(e.target.value))}
                  className="field"
                />
              </div>
            </div>
          )}
        </div>
      )}

      {/* STEP 4: TICKETS */}
      {currentStep === 4 && (
        <div className="space-y-4">
          <div>
            <label htmlFor="wizard-f13" className="block font-medium mb-1">Ticket name</label>
            <input
              id="wizard-f13"
              type="text"
              value={ticketName}
              onChange={(e) => setTicketName(e.target.value)}
              className="field"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="wizard-f14" className="block font-medium mb-1">
                Price in rupees
              </label>
              <input
                id="wizard-f14"
                type="number"
                min={0}
                value={ticketPrice}
                onChange={(e) => setTicketPrice(Number(e.target.value))}
                className="field"
              />
              <span className="text-sm text-soft">0 makes it free</span>
            </div>
            <div>
              <label htmlFor="wizard-f15" className="block font-medium mb-1">Seats on this ticket</label>
              <input
                id="wizard-f15"
                type="number"
                min={1}
                value={ticketCapacity}
                onChange={(e) => setTicketCapacity(Number(e.target.value))}
                className="field"
              />
            </div>
          </div>
        </div>
      )}

      {currentStep === 4 && ticketPrice > 0 && (
        <div className="mt-4 space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="wizard-upi" className="block font-medium mb-1">UPI ID that receives the money</label>
              <input
                id="wizard-upi"
                type="text"
                value={upiId}
                onChange={(e) => setUpiId(e.target.value)}
                placeholder="name@bank"
                className="field"
              />
            </div>
            <div>
              <label htmlFor="wizard-payee" className="block font-medium mb-1">Name on that UPI account</label>
              <input
                id="wizard-payee"
                type="text"
                maxLength={100}
                value={payeeName}
                onChange={(e) => setPayeeName(e.target.value)}
                className="field"
              />
            </div>
          </div>
          <p className="text-sm text-soft">
            Attendees pay this UPI ID directly by QR code and enter their reference number. You confirm each payment in the
            Payments tab, and only then is their pass issued.
          </p>
          {upiId && !isValidUpiId(upiId) && <p className="text-sm text-bad">This does not look like a UPI ID. Example: name@okaxis</p>}
        </div>
      )}

      {/* STEP 5: SESSIONS */}
      {currentStep === 5 && (
        <div className="space-y-4">
          <p className="text-soft">Attendance is taken at each session. A short event needs only one.</p>
          <ul className="divide-y divide-line border-y border-line">
            {blocks.map((b, idx) => (
              <li key={idx} className="py-4 space-y-2">
                <div className="flex gap-2">
                  <input
                    type="text"
                    aria-label={`Name of session ${idx + 1}`}
                    value={b.title}
                    onChange={(e) => updateBlock(idx, 'title', e.target.value)}
                    className="field"
                  />
                  {blocks.length > 1 && (
                    <button
                      type="button"
                      onClick={() => removeBlock(idx)}
                      aria-label={`Remove session ${idx + 1}`}
                      className="btn btn-quiet px-3 shrink-0 text-soft hover:text-bad"
                    >
                      <Trash2 className="w-5 h-5" />
                    </button>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    aria-label={`Session ${idx + 1} starts`}
                    value={b.startTime}
                    onChange={(e) => updateBlock(idx, 'startTime', e.target.value)}
                    className="field"
                    placeholder="09:00 AM"
                  />
                  <span className="text-soft">to</span>
                  <input
                    type="text"
                    aria-label={`Session ${idx + 1} ends`}
                    value={b.endTime}
                    onChange={(e) => updateBlock(idx, 'endTime', e.target.value)}
                    className="field"
                    placeholder="10:30 AM"
                  />
                </div>
              </li>
            ))}
          </ul>
          <button type="button" onClick={addBlock} className="btn btn-soft">
            <Plus className="w-4 h-4" /> Add session
          </button>
        </div>
      )}

      {/* STEP 6: CERTIFICATE SETTINGS */}
      {currentStep === 6 && (
        <CertificateFields value={certificate} onChange={setCertificate} sessionCount={blocks.length} />
      )}

      {/* STEP 7: REVIEW */}
      {currentStep === 7 && (
        <div className="space-y-6">
          <dl className="grid grid-cols-[6rem_1fr] gap-x-4 gap-y-2">
            <dt className="text-soft">Event</dt>
            <dd className="font-semibold break-words">{name || 'No name yet'}</dd>
            <dt className="text-soft">When</dt>
            <dd>{formatDate(date)}</dd>
            <dt className="text-soft">Where</dt>
            <dd className="break-words">{[venue, location].filter(Boolean).join(', ') || 'No venue yet'}</dd>
            <dt className="text-soft">Ticket</dt>
            <dd className="break-words">
              {ticketName}, {formatCurrency(ticketPrice)}
            </dd>
            <dt className="text-soft">Sessions</dt>
            <dd>{blocks.length}</dd>
          </dl>

          <ul className="divide-y divide-line border-y border-line">
            {checks.map((c) => (
              <li key={c.label} className="py-2.5 flex items-center justify-between gap-3">
                <span>{c.label}</span>
                {c.valid ? (
                  <CheckCircle2 role="img" aria-label="Ready" className="w-5 h-5 text-good shrink-0" />
                ) : (
                  <span className="flex items-center gap-1.5 text-warn font-medium shrink-0">
                    <AlertTriangle className="w-4 h-4" /> Missing
                  </span>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="mt-6 pt-4 border-t border-line flex items-center justify-between gap-2">
        {currentStep > 1 ? (
          <button type="button" onClick={() => setCurrentStep(currentStep - 1)} className="btn btn-quiet">
            Back
          </button>
        ) : (
          <div />
        )}

        {currentStep < 7 ? (
          <button type="button" onClick={() => setCurrentStep(currentStep + 1)} className="btn btn-primary">
            Continue
          </button>
        ) : (
          <div className="flex items-center gap-2">
            <button type="button" onClick={() => handleFinish(false)} disabled={submitting} className="btn btn-quiet">
              Save draft
            </button>
            <button
              type="button"
              onClick={() => handleFinish(true)}
              disabled={submitting || !allPassed}
              className="btn btn-primary"
            >
              {submitting ? 'Saving...' : 'Publish'}
            </button>
          </div>
        )}
      </div>
    </Modal>
  );
};
