import React, { useState, useEffect } from 'react';
import {
  Users,
  AlertCircle,
  Plus,
  Trash2,
} from 'lucide-react';
import { Modal } from '../common/Modal';
import { EventItem, TicketType, Registration } from '../../types';
import { describeBookingError, fetchTicketsForEvent, submitRegistration } from '../../services/bookingService';
import { describeFirestoreError } from '../../services/firestoreUtils';
import { useAuth } from '../../context/AuthContext';
import { shortTime } from '../../utils/eventLook';
import { formatCurrency, formatDate } from '../../utils/formatters';

interface RegistrationModalProps {
  isOpen: boolean;
  onClose: () => void;
  event: EventItem | null;
  onSuccess: (registration: Registration) => void;
}

export const RegistrationModal: React.FC<RegistrationModalProps> = ({
  isOpen,
  onClose,
  event,
  onSuccess,
}) => {
  const { currentUser } = useAuth();
  const [tickets, setTickets] = useState<TicketType[]>([]);
  const [selectedTicketId, setSelectedTicketId] = useState<string>('');
  const [loadingTickets, setLoadingTickets] = useState<boolean>(true);
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Form Fields
  const [name, setName] = useState(currentUser?.name || '');
  const [email, setEmail] = useState(currentUser?.email || '');
  const [phone, setPhone] = useState(currentUser?.phone || '');
  const [department, setDepartment] = useState(currentUser?.department || '');
  const [college, setCollege] = useState(currentUser?.college || '');

  // Team fields
  const [teamName, setTeamName] = useState('');
  const [teamMembers, setTeamMembers] = useState<Array<{ name: string; email: string; phone?: string }>>([
    { name: currentUser?.name || '', email: currentUser?.email || '', phone: currentUser?.phone || '' },
    // The smallest team the event allows, so nobody has to find out from an error.
    ...Array.from({ length: Math.max(0, (event?.minTeamSize || 1) - 1) }, () => ({ name: '', email: '', phone: '' })),
  ]);

  // Custom fields answers
  const [customAnswers, setCustomAnswers] = useState<Record<string, any>>({});

  useEffect(() => {
    if (event && isOpen) {
      setLoadingTickets(true);
      fetchTicketsForEvent(event.id)
        .then((t) => {
          setTickets(t);
          if (t.length > 0) setSelectedTicketId(t[0].id);
        })
        .catch((err) => setErrorMsg(describeFirestoreError(err)))
        .finally(() => setLoadingTickets(false));

      // Reset errors
      setErrorMsg(null);
    }
  }, [event, isOpen]);

  if (!event) return null;

  const selectedTicket = tickets.find((t) => t.id === selectedTicketId) || tickets[0];

  const full =
    !!selectedTicket &&
    (selectedTicket.soldCount >= selectedTicket.capacity || event.registeredCount >= event.capacity);

  const addTeamMember = () => {
    if (event.maxTeamSize && teamMembers.length >= event.maxTeamSize) return;
    setTeamMembers([...teamMembers, { name: '', email: '', phone: '' }]);
  };

  const removeTeamMember = (idx: number) => {
    if (teamMembers.length <= (event.minTeamSize || 1)) return;
    setTeamMembers(teamMembers.filter((_, i) => i !== idx));
  };

  const updateMember = (idx: number, field: string, value: string) => {
    const next = [...teamMembers];
    next[idx] = { ...next[idx], [field]: value };
    setTeamMembers(next);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name || !email) {
      setErrorMsg('Please fill in attendee name and email.');
      return;
    }

    if (event.isTeamEvent && !teamName) {
      setErrorMsg('Please enter your Team Name.');
      return;
    }

    if (!selectedTicket) {
      setErrorMsg('This event has no tickets yet.');
      return;
    }

    setSubmitting(true);
    setErrorMsg(null);

    try {
      const reg = await submitRegistration({
        eventId: event.id,
        ticketId: selectedTicket.id,
        attendeeName: name,
        attendeeEmail: email,
        attendeePhone: phone,
        attendeeDept: department,
        attendeeCollege: college,
        teamName: event.isTeamEvent ? teamName : undefined,
        teamMembers: event.isTeamEvent ? teamMembers : undefined,
        customFieldsData: customAnswers,
      });

      onSuccess(reg);
      onClose();
    } catch (err) {
      setErrorMsg(describeBookingError(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={`Book ${event.name}`}
      subtitle={`${formatDate(event.date)}, ${shortTime(event.startTime)} · ${event.venue}`}
      maxWidth="xl"
    >
      <form onSubmit={handleSubmit} className="space-y-6">
        {errorMsg && (
          <div className="p-3 bg-bad-soft rounded-[10px] text-bad flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        {/* 1. Ticket Selection */}
        <div>
          <label className="block font-semibold mb-2">Ticket</label>
          {loadingTickets ? (
            <div className="p-4 text-center text-soft bg-wash rounded-[10px]">
              Loading tickets…
            </div>
          ) : tickets.length === 0 ? (
            <div className="p-3 bg-wash rounded-[10px] text-soft">
              This event has no tickets yet.
            </div>
          ) : (
            <div className="space-y-2">
              {tickets.map((t) => (
                <label
                  key={t.id}
                  className={`flex items-start justify-between p-3.5 rounded-[10px] border cursor-pointer transition-colors ${
                    selectedTicketId === t.id
                      ? 'border-brand ring-1 ring-brand'
                      : 'border-line hover:border-[#c4c8d0]'
                  }`}
                >
                  <div className="flex items-start gap-3">
                    <input
                      type="radio"
                      name="ticketTier"
                      checked={selectedTicketId === t.id}
                      onChange={() => setSelectedTicketId(t.id)}
                      className="mt-1 w-4 h-4 accent-brand"
                    />
                    <div>
                      <p className="font-semibold">{t.name}</p>
                      <p className="text-sm text-soft mt-0.5">{t.description}</p>
                      {t.perks && (
                        <div className="flex flex-wrap gap-1 mt-1.5">
                          {t.perks.map((p, i) => (
                            <span
                              key={i}
                              className="px-1.5 py-0.5 bg-tint text-sm text-ink rounded"
                            >
                              ✓ {p}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                  <div className="text-right shrink-0 pl-3">
                    <span className="font-semibold">
                      {formatCurrency(t.price)}
                    </span>
                    <p className="text-sm text-soft">
                      {t.soldCount < t.capacity
                        ? `${t.capacity - t.soldCount} left`
                        : event.waitlistEnabled
                          ? 'Full, join waitlist'
                          : 'Sold out'}
                    </p>
                  </div>
                </label>
              ))}
            </div>
          )}
        </div>

        {/* 2. Team Information if isTeamEvent */}
        {event.isTeamEvent && (
          <div className="p-4 bg-wash rounded-[10px] space-y-3">
            <div className="flex items-center justify-between border-b border-line pb-2">
              <div className="flex items-center gap-2">
                <Users className="w-4 h-4 text-brand" />
                <h4 className="font-semibold text-ink text-sm">Team</h4>
              </div>
              <span className="text-sm text-soft">
                Size: {event.minTeamSize || 2} to {event.maxTeamSize || 4} members
              </span>
            </div>

            <div>
              <label className="block mb-1 font-medium">
                Team name <span className="text-brand">*</span>
              </label>
              <input
                type="text"
                required
                value={teamName}
                onChange={(e) => setTeamName(e.target.value)}
                aria-label="Team name"
                className="field"
              />
            </div>

            <div className="space-y-2 pt-1">
              <div className="flex items-center justify-between text-sm text-soft">
                <span>Members</span>
                {(!event.maxTeamSize || teamMembers.length < event.maxTeamSize) && (
                  <button
                    type="button"
                    onClick={addTeamMember}
                    className="flex items-center gap-1 text-brand min-h-11 font-semibold"
                  >
                    <Plus className="w-3 h-3" /> Add member
                  </button>
                )}
              </div>

              {teamMembers.map((m, idx) => (
                <div key={idx} className="flex items-center gap-2">
                  <span className="text-sm text-soft w-4">{idx + 1}.</span>
                  <input
                    type="text"
                    required
                    placeholder="Name"
                    value={m.name}
                    onChange={(e) => updateMember(idx, 'name', e.target.value)}
                    className="field flex-1 min-w-0"
                  />
                  <input
                    type="email"
                    required
                    placeholder="Email"
                    value={m.email}
                    onChange={(e) => updateMember(idx, 'email', e.target.value)}
                    className="field flex-1 min-w-0"
                  />
                  {teamMembers.length > (event.minTeamSize || 1) && (
                    <button
                      type="button"
                      onClick={() => removeTeamMember(idx)}
                      aria-label={`Remove member ${idx + 1}`}
                      className="p-2 text-soft hover:text-bad"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        {/* 3. Primary Contact / Lead Details */}
        <div className="space-y-3">
          <h4 className="font-semibold">
            {event.isTeamEvent ? 'Team leader' : 'Your details'}
          </h4>

          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <label className="block mb-1 font-medium">Full name</label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="field"
              />
            </div>
            <div>
              <label className="block mb-1 font-medium">Email</label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="field"
              />
            </div>
          </div>

          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <label className="block mb-1 font-medium">Phone</label>
              <input
                type="tel"
                required
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                className="field"
              />
            </div>
            <div>
              <label className="block mb-1 font-medium">Department</label>
              <input
                type="text"
                value={department}
                onChange={(e) => setDepartment(e.target.value)}
                className="field"
              />
            </div>
            <div>
              <label className="block mb-1 font-medium">College or organization</label>
              <input
                type="text"
                value={college}
                onChange={(e) => setCollege(e.target.value)}
                className="field"
              />
            </div>
          </div>
        </div>

        {/* 4. Custom Form Fields (configured by organizer) */}
        {event.customFormFields && event.customFormFields.length > 0 && (
          <div className="space-y-3 pt-2">
            <h4 className="font-semibold">
              From the organizer
            </h4>
            {event.customFormFields.map((field) => (
              <div key={field.id}>
                <label className="block mb-1 font-medium">
                  {field.label} {field.required && <span className="text-brand">*</span>}
                </label>

                {field.type === 'select' ? (
                  <select
                    required={field.required}
                    value={customAnswers[field.id] || ''}
                    onChange={(e) =>
                      setCustomAnswers({ ...customAnswers, [field.id]: e.target.value })
                    }
                    className="field"
                  >
                    <option value="">Select option</option>
                    {field.options?.map((opt, i) => (
                      <option key={i} value={opt}>
                        {opt}
                      </option>
                    ))}
                  </select>
                ) : field.type === 'checkbox' ? (
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={!!customAnswers[field.id]}
                      onChange={(e) =>
                        setCustomAnswers({ ...customAnswers, [field.id]: e.target.checked })
                      }
                      className="rounded accent-brand"
                    />
                    <span className="text-ink">Yes, check to confirm requirement</span>
                  </label>
                ) : (
                  <input
                    type={field.type === 'number' ? 'number' : 'text'}
                    required={field.required}
                    placeholder={field.placeholder || ''}
                    value={customAnswers[field.id] || ''}
                    onChange={(e) =>
                      setCustomAnswers({ ...customAnswers, [field.id]: e.target.value })
                    }
                    className="field"
                  />
                )}
              </div>
            ))}
          </div>
        )}

        <div className="pt-4 border-t border-line">
          <div className="flex items-baseline justify-between gap-4">
            <span className="font-semibold">Total</span>
            <span className="text-xl font-semibold tabular-nums">{formatCurrency(selectedTicket?.price || 0)}</span>
          </div>
          <p className="mt-1 text-[15px] text-soft">
            {full
              ? event.waitlistEnabled
                ? 'This event is full. You pay nothing now, and the organizer can give you a seat if one frees up.'
                : 'This ticket is sold out.'
              : selectedTicket?.price
              ? 'Pay by UPI in the next step. Your seat is held for 30 minutes, and you get your pass once the organizer confirms your payment.'
              : event.approvalRequired
              ? 'The organizer reviews each booking before it is confirmed.'
              : 'You get your pass right away.'}
          </p>
          <button type="submit" disabled={submitting || !selectedTicket || (full && !event.waitlistEnabled)} className="btn btn-primary w-full mt-4">
            {submitting ? 'Booking…' : full ? (event.waitlistEnabled ? 'Join the waitlist' : 'Sold out') : selectedTicket?.price ? 'Continue to payment' : 'Book my seat'}
          </button>
        </div>
      </form>
    </Modal>
  );
};
