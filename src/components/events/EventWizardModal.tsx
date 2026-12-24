import React, { useState } from 'react';
import {
  CheckCircle2,
  AlertTriangle,
  Calendar,
  MapPin,
  Ticket,
  Clock,
  Award,
  Layers,
  Sparkles,
  ArrowRight,
  ArrowLeft,
  Plus,
  Trash2,
} from 'lucide-react';
import { Modal } from '../common/Modal';
import { EventItem, TicketType } from '../../types';
import { changeEventStatus, createEvent } from '../../services/eventService';
import { createTicket } from '../../services/bookingService';
import { createAttendanceBlock } from '../../services/attendanceService';
import { describeFirestoreError } from '../../services/firestoreUtils';
import { useAuth } from '../../context/AuthContext';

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
  const [ticketPrice, setTicketPrice] = useState<number>(0); // Commission-free 0 INR
  const [ticketCapacity, setTicketCapacity] = useState<number>(200);

  // Attendance Blocks
  const [blocks, setBlocks] = useState<Array<{ title: string; startTime: string; endTime: string }>>([
    { title: 'Block 1: Check-in & Keynote', startTime: '09:00 AM', endTime: '10:30 AM' },
    { title: 'Block 2: Mentor Review & Architecture', startTime: '11:30 AM', endTime: '02:00 PM' },
    { title: 'Block 3: Prototype Demo & Pitch', startTime: '03:00 PM', endTime: '05:30 PM' },
  ]);

  // Certificate Settings
  const [certEnabled, setCertEnabled] = useState(true);
  const [certTitle, setCertTitle] = useState('Certificate of Participation & Technical Achievement');
  const [certType, setCertType] = useState<'PARTICIPATION' | 'COMPLETION' | 'WINNER'>('COMPLETION');
  const [certIssuer, setCertIssuer] = useState(currentUser?.name || '');
  const [certDesignation, setCertDesignation] = useState('Lead Convener & Operations Head');
  const [certCriteriaRule, setCertCriteriaRule] = useState<'MIN_SESSIONS' | 'PERCENTAGE'>('MIN_SESSIONS');
  const [minSessions, setMinSessions] = useState(2);
  const [minPercentage, setMinPercentage] = useState(75);

  const addBlock = () => {
    setBlocks([
      ...blocks,
      {
        title: `Block ${blocks.length + 1}: Checkpoint Session`,
        startTime: '02:00 PM',
        endTime: '04:00 PM',
      },
    ]);
  };

  const removeBlock = (idx: number) => {
    setBlocks(blocks.filter((_, i) => i !== idx));
  };

  const updateBlock = (idx: number, field: string, val: string) => {
    const next = [...blocks];
    next[idx] = { ...next[idx], [field]: val };
    setBlocks(next);
  };

  // Readiness Checklist checks
  const checks = [
    { label: 'Event Details & Scope Defined', valid: !!name && !!description },
    { label: 'High-Resolution Banner URL Provided', valid: !!banner },
    { label: 'Venue and Schedule Configured', valid: !!date && !!venue },
    { label: 'Registration Capacity & Rules Set', valid: capacity > 0 },
    { label: 'Commission-Free Ticket Configured', valid: !!ticketName && ticketCapacity > 0 },
    { label: 'Session Attendance Blocks Configured', valid: blocks.length >= 1 },
    { label: 'Verifiable E-Certificate Rules Defined', valid: !certEnabled || (!!certTitle && !!certIssuer) },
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
        organizationName: currentOrg?.name || 'EasyBook Verified Hub',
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
        customFormFields: [
          { id: 'f_dept', label: 'Department / Major', type: 'text', required: true },
          { id: 'f_college', label: 'College / Organization Name', type: 'text', required: true },
          { id: 'f_github', label: 'Project / GitHub Link', type: 'text', required: false },
        ],
        certificateSettings: {
          enabled: certEnabled,
          title: certTitle,
          type: certType,
          issuerName: certIssuer,
          issuerDesignation: certDesignation,
          organizationName: currentOrg?.name || 'EasyBook Verified Hub',
          criteria: {
            rule: certCriteriaRule,
            minSessions: certCriteriaRule === 'MIN_SESSIONS' ? minSessions : undefined,
            minPercentage: certCriteriaRule === 'PERCENTAGE' ? minPercentage : undefined,
          },
        },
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
        description: 'General pass with 100% direct revenue (₹0 EasyBook commission)',
        price: ticketPrice,
        capacity: ticketCapacity,
        saleStart: new Date().toISOString(),
        saleEnd: registrationDeadline,
        active: true,
      });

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
      title="Create New Event — Operations Wizard"
      subtitle={`Step ${currentStep} of 7 • Multi-Session Lifecycle Builder`}
      maxWidth="2xl"
    >
      {errorMsg && (
        <div className="mb-4 p-3 bg-bad-soft border border-bad-line rounded-xl text-bad text-sm">{errorMsg}</div>
      )}

      {/* Wizard Progress Stepper */}
      <div className="flex items-center justify-between mb-6 pb-4 border-b border-line text-[13px] overflow-x-auto gap-2">
        {[
          { num: 1, label: 'Basics' },
          { num: 2, label: 'Schedule' },
          { num: 3, label: 'Registration' },
          { num: 4, label: 'Tickets' },
          { num: 5, label: 'Sessions' },
          { num: 6, label: 'Certificates' },
          { num: 7, label: 'Checklist' },
        ].map((s) => (
          <button
            key={s.num}
            onClick={() => setCurrentStep(s.num)}
            className={`flex items-center gap-1.5 px-2.5 py-1 rounded transition-colors shrink-0 ${
              currentStep === s.num
                ? 'bg-brand-soft text-brand border border-brand-line font-semibold'
                : currentStep > s.num
                ? 'text-ink hover:text-ink'
                : 'text-soft'
            }`}
          >
            <span
              className={`w-4 h-4 rounded-full flex items-center justify-center text-[13px] ${
                currentStep === s.num
                  ? 'bg-brand text-white font-bold'
                  : currentStep > s.num
                  ? 'bg-line text-ink'
                  : 'bg-tint text-soft'
              }`}
            >
              {s.num}
            </span>
            <span>{s.label}</span>
          </button>
        ))}
      </div>

      {/* STEP 1: BASICS */}
      {currentStep === 1 && (
        <div className="space-y-4">
          <div>
            <label className="block text-sm font-medium text-ink mb-1">
              Event Name <span className="text-brand">*</span>
            </label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full px-3 py-2 text-sm bg-wash border border-line rounded-xl text-ink focus:outline-none focus:border-brand-line"
              placeholder="e.g. Smart India Hackathon Regional Prelims"
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-ink mb-1">Category</label>
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="w-full px-3 py-2 text-sm bg-wash border border-line rounded-xl text-ink focus:outline-none focus:border-brand-line"
            >
              <option value="Hackathon & Competitions">Hackathon & Competitions</option>
              <option value="Engineering & Tech Conference">Engineering & Tech Conference</option>
              <option value="Workshop & Hands-On Lab">Workshop & Hands-On Lab</option>
              <option value="Research & AI">Research & AI</option>
              <option value="Cultural & Fest">Cultural & Fest</option>
            </select>
          </div>

          <div>
            <label className="block text-sm font-medium text-ink mb-1">Description</label>
            <textarea
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="w-full px-3 py-2 text-sm bg-wash border border-line rounded-xl text-ink focus:outline-none focus:border-brand-line"
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-ink mb-1">Banner Image URL</label>
            <input
              type="text"
              value={banner}
              onChange={(e) => setBanner(e.target.value)}
              className="w-full px-3 py-2 text-sm bg-wash border border-line rounded-xl text-ink focus:outline-none focus:border-brand-line"
            />
            {banner && (
              <img
                src={banner}
                alt="preview"
                className="mt-2 w-full h-28 object-cover rounded-xl border border-line"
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
              <label className="block text-sm font-medium text-ink mb-1">Event Date</label>
              <input
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-wash border border-line rounded-xl text-ink focus:outline-none focus:border-brand-line"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-ink mb-1">Event Mode</label>
              <select
                value={eventMode}
                onChange={(e) => setEventMode(e.target.value as any)}
                className="w-full px-3 py-2 text-sm bg-wash border border-line rounded-xl text-ink focus:outline-none focus:border-brand-line"
              >
                <option value="IN_PERSON">In-Person</option>
                <option value="HYBRID">Hybrid</option>
                <option value="ONLINE">Online</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-sm font-medium text-ink mb-1">Start Time</label>
              <input
                type="text"
                value={startTime}
                onChange={(e) => setStartTime(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-wash border border-line rounded-xl text-ink focus:outline-none focus:border-brand-line"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-ink mb-1">End Time</label>
              <input
                type="text"
                value={endTime}
                onChange={(e) => setEndTime(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-wash border border-line rounded-xl text-ink focus:outline-none focus:border-brand-line"
              />
            </div>
          </div>

          <div>
            <label className="block text-sm font-medium text-ink mb-1">Venue / Auditorium</label>
            <input
              type="text"
              value={venue}
              onChange={(e) => setVenue(e.target.value)}
              className="w-full px-3 py-2 text-sm bg-wash border border-line rounded-xl text-ink focus:outline-none focus:border-brand-line"
              placeholder="Auditorium Complex or Hall name"
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-ink mb-1">City / Region</label>
            <input
              type="text"
              value={location}
              onChange={(e) => setLocation(e.target.value)}
              className="w-full px-3 py-2 text-sm bg-wash border border-line rounded-xl text-ink focus:outline-none focus:border-brand-line"
            />
          </div>
        </div>
      )}

      {/* STEP 3: REGISTRATION CONFIGURATION */}
      {currentStep === 3 && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-sm font-medium text-ink mb-1">Total Capacity</label>
              <input
                type="number"
                value={capacity}
                onChange={(e) => setCapacity(Number(e.target.value))}
                className="w-full px-3 py-2 text-sm bg-wash border border-line rounded-xl text-ink focus:outline-none focus:border-brand-line"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-ink mb-1">Deadline</label>
              <input
                type="datetime-local"
                value={registrationDeadline}
                onChange={(e) => setRegistrationDeadline(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-wash border border-line rounded-xl text-ink focus:outline-none focus:border-brand-line"
              />
            </div>
          </div>

          {/* Team configuration toggle */}
          <div className="p-3 bg-wash border border-line rounded-xl space-y-2">
            <label className="flex items-center justify-between cursor-pointer">
              <span className="text-sm font-medium text-ink">Enable Team / Group Registrations</span>
              <input
                type="checkbox"
                checked={isTeamEvent}
                onChange={(e) => setIsTeamEvent(e.target.checked)}
                className="rounded accent-brand"
              />
            </label>
            {isTeamEvent && (
              <div className="grid grid-cols-2 gap-3 pt-2 border-t border-line">
                <div>
                  <label className="block text-[13px] text-soft mb-1">Min Team Members</label>
                  <input
                    type="number"
                    min={1}
                    value={minTeamSize}
                    onChange={(e) => setMinTeamSize(Number(e.target.value))}
                    className="w-full px-2.5 py-1.5 text-sm bg-white border border-line rounded text-ink"
                  />
                </div>
                <div>
                  <label className="block text-[13px] text-soft mb-1">Max Team Members</label>
                  <input
                    type="number"
                    min={minTeamSize}
                    value={maxTeamSize}
                    onChange={(e) => setMaxTeamSize(Number(e.target.value))}
                    className="w-full px-2.5 py-1.5 text-sm bg-white border border-line rounded text-ink"
                  />
                </div>
              </div>
            )}
          </div>

          <div className="grid grid-cols-2 gap-3">
            <label className="flex items-center gap-2 p-3 bg-wash border border-line rounded-xl cursor-pointer">
              <input
                type="checkbox"
                checked={approvalRequired}
                onChange={(e) => setApprovalRequired(e.target.checked)}
                className="rounded accent-brand"
              />
              <div>
                <p className="text-sm font-medium text-ink">Require Manual Approval</p>
                <p className="text-[13px] text-soft">Applications start as PENDING</p>
              </div>
            </label>

            <label className="flex items-center gap-2 p-3 bg-wash border border-line rounded-xl cursor-pointer">
              <input
                type="checkbox"
                checked={waitlistEnabled}
                onChange={(e) => setWaitlistEnabled(e.target.checked)}
                className="rounded accent-brand"
              />
              <div>
                <p className="text-sm font-medium text-ink">Waitlist</p>
                <p className="text-[13px] text-soft">Join when full; you promote people</p>
              </div>
            </label>
          </div>
        </div>
      )}

      {/* STEP 4: TICKETS */}
      {currentStep === 4 && (
        <div className="space-y-4">
          <div className="p-3 bg-brand-soft border border-brand-line rounded-xl text-sm text-brand">
            <p className="font-semibold">EasyBook 0% Commission Policy</p>
            <p className="text-[13px] text-brand mt-0.5">
              100% of the ticket price goes directly to your organization. Free events have ₹0 cost.
            </p>
          </div>

          <div>
            <label className="block text-sm font-medium text-ink mb-1">Ticket Tier Name</label>
            <input
              type="text"
              value={ticketName}
              onChange={(e) => setTicketName(e.target.value)}
              className="w-full px-3 py-2 text-sm bg-wash border border-line rounded-xl text-ink focus:outline-none focus:border-brand-line"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-sm font-medium text-ink mb-1">
                Price (INR ₹)
              </label>
              <input
                type="number"
                min={0}
                value={ticketPrice}
                onChange={(e) => setTicketPrice(Number(e.target.value))}
                className="w-full px-3 py-2 text-sm bg-wash border border-line rounded-xl text-ink focus:outline-none focus:border-brand-line"
              />
              <span className="text-[13px] text-soft">Set 0 for free community pass</span>
            </div>
            <div>
              <label className="block text-sm font-medium text-ink mb-1">Allocation Capacity</label>
              <input
                type="number"
                min={1}
                value={ticketCapacity}
                onChange={(e) => setTicketCapacity(Number(e.target.value))}
                className="w-full px-3 py-2 text-sm bg-wash border border-line rounded-xl text-ink focus:outline-none focus:border-brand-line"
              />
            </div>
          </div>
        </div>
      )}

      {/* STEP 5: DYNAMIC ATTENDANCE BLOCKS */}
      {currentStep === 5 && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h4 className="text-sm font-semibold text-ink">Dynamic Attendance Blocks</h4>
              <p className="text-[13px] text-soft">
                Attendance is session-aware. Scans record into the active block.
              </p>
            </div>
            <button
              onClick={addBlock}
              className="flex items-center gap-1 px-2.5 py-1 text-sm text-brand bg-brand-soft border border-brand-line rounded hover:bg-brand-soft"
            >
              <Plus className="w-3 h-3" /> Add Block
            </button>
          </div>

          <div className="space-y-2 max-h-60 overflow-y-auto">
            {blocks.map((b, idx) => (
              <div
                key={idx}
                className="p-3 bg-wash border border-line rounded-xl flex items-center gap-3 text-sm"
              >
                <span className="w-5 h-5 rounded-full bg-tint text-ink flex items-center justify-center text-[13px] font-mono shrink-0">
                  {idx + 1}
                </span>
                <input
                  type="text"
                  value={b.title}
                  onChange={(e) => updateBlock(idx, 'title', e.target.value)}
                  className="flex-1 px-2.5 py-1 text-sm bg-white border border-line rounded text-ink"
                  placeholder="Block Title"
                />
                <input
                  type="text"
                  value={b.startTime}
                  onChange={(e) => updateBlock(idx, 'startTime', e.target.value)}
                  className="w-24 px-2 py-1 text-sm bg-white border border-line rounded text-ink"
                  placeholder="09:00 AM"
                />
                <input
                  type="text"
                  value={b.endTime}
                  onChange={(e) => updateBlock(idx, 'endTime', e.target.value)}
                  className="w-24 px-2 py-1 text-sm bg-white border border-line rounded text-ink"
                  placeholder="10:30 AM"
                />
                {blocks.length > 1 && (
                  <button
                    onClick={() => removeBlock(idx)}
                    className="p-1 text-soft hover:text-bad"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* STEP 6: CERTIFICATE SETTINGS */}
      {currentStep === 6 && (
        <div className="space-y-4">
          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={certEnabled}
              onChange={(e) => setCertEnabled(e.target.checked)}
              className="rounded accent-brand"
            />
            <span className="text-sm font-medium text-ink">Enable Verifiable E-Certificates</span>
          </label>

          {certEnabled && (
            <>
              <div>
                <label className="block text-sm font-medium text-ink mb-1">
                  Certificate Title
                </label>
                <input
                  type="text"
                  value={certTitle}
                  onChange={(e) => setCertTitle(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-wash border border-line rounded-xl text-ink"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-sm font-medium text-ink mb-1">
                    Certificate Type
                  </label>
                  <select
                    value={certType}
                    onChange={(e) => setCertType(e.target.value as any)}
                    className="w-full px-3 py-2 text-sm bg-wash border border-line rounded-xl text-ink"
                  >
                    <option value="COMPLETION">Completion</option>
                    <option value="PARTICIPATION">Participation</option>
                    <option value="WINNER">Winner / Merit</option>
                  </select>
                </div>
                <div>
                  <label className="block text-sm font-medium text-ink mb-1">
                    Eligibility Rule
                  </label>
                  <select
                    value={certCriteriaRule}
                    onChange={(e) => setCertCriteriaRule(e.target.value as any)}
                    className="w-full px-3 py-2 text-sm bg-wash border border-line rounded-xl text-ink"
                  >
                    <option value="MIN_SESSIONS">Minimum Sessions Attended</option>
                    <option value="PERCENTAGE">Minimum Attendance Percentage (%)</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-sm font-medium text-ink mb-1">
                    Signatory / Issuer Name
                  </label>
                  <input
                    type="text"
                    value={certIssuer}
                    onChange={(e) => setCertIssuer(e.target.value)}
                    className="w-full px-3 py-2 text-sm bg-wash border border-line rounded-xl text-ink"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-ink mb-1">
                    Signatory Designation
                  </label>
                  <input
                    type="text"
                    value={certDesignation}
                    onChange={(e) => setCertDesignation(e.target.value)}
                    className="w-full px-3 py-2 text-sm bg-wash border border-line rounded-xl text-ink"
                  />
                </div>
              </div>
            </>
          )}
        </div>
      )}

      {/* STEP 7: READINESS CHECKLIST */}
      {currentStep === 7 && (
        <div className="space-y-4">
          <div className="p-3 bg-wash border border-line rounded-xl">
            <h4 className="text-sm font-semibold text-ink mb-2">Event Pre-Flight Readiness Checklist</h4>
            <div className="space-y-2">
              {checks.map((c, i) => (
                <div key={i} className="flex items-center justify-between text-sm py-1">
                  <span className="text-ink">{c.label}</span>
                  {c.valid ? (
                    <span className="flex items-center gap-1 text-brand font-medium text-[13px]">
                      <CheckCircle2 className="w-3.5 h-3.5" /> Ready
                    </span>
                  ) : (
                    <span className="flex items-center gap-1 text-warn font-medium text-[13px]">
                      <AlertTriangle className="w-3.5 h-3.5" /> Needs Attention
                    </span>
                  )}
                </div>
              ))}
            </div>
          </div>

          <div className="p-3 bg-white border border-line rounded-xl text-sm space-y-1">
            <p className="text-ink">
              <span className="text-soft">Event:</span> {name}
            </p>
            <p className="text-ink">
              <span className="text-soft">Venue:</span> {venue}, {location} ({date})
            </p>
            <p className="text-ink">
              <span className="text-soft">Attendance Blocks:</span> {blocks.length} sessions defined
            </p>
            <p className="text-ink">
              <span className="text-soft">Ticket:</span> {ticketName} (₹{ticketPrice})
            </p>
          </div>
        </div>
      )}

      {/* Wizard Footer Controls */}
      <div className="mt-6 pt-4 border-t border-line flex items-center justify-between">
        {currentStep > 1 ? (
          <button
            onClick={() => setCurrentStep(currentStep - 1)}
            className="flex items-center gap-1 px-3 py-1.5 text-sm text-ink hover:text-ink bg-tint rounded-xl"
          >
            <ArrowLeft className="w-3.5 h-3.5" /> Previous
          </button>
        ) : (
          <div />
        )}

        {currentStep < 7 ? (
          <button
            onClick={() => setCurrentStep(currentStep + 1)}
            className="flex items-center gap-1 px-4 py-1.5 text-sm font-semibold text-white bg-brand hover:bg-brand-deep rounded-xl transition-colors"
          >
            Continue <ArrowRight className="w-3.5 h-3.5" />
          </button>
        ) : (
          <div className="flex items-center gap-2">
            <button
              onClick={() => handleFinish(false)}
              disabled={submitting}
              className="px-3 py-1.5 text-sm font-medium text-ink hover:text-ink bg-tint rounded-xl"
            >
              Save as Draft
            </button>
            <button
              onClick={() => handleFinish(true)}
              disabled={submitting || !allPassed}
              className="flex items-center gap-1.5 px-4 py-1.5 text-sm font-semibold text-white bg-brand hover:bg-brand-deep disabled:opacity-40 rounded-xl transition-colors"
            >
              <Sparkles className="w-3.5 h-3.5" />
              {submitting ? 'Publishing...' : 'Publish Event Live'}
            </button>
          </div>
        )}
      </div>
    </Modal>
  );
};
