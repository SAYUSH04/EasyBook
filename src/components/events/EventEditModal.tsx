import React, { useEffect, useState } from 'react';
import { Modal } from '../common/Modal';
import { CertificateFields, certificateSettingsError } from './CertificateFields';
import { EventItem, TicketType } from '../../types';
import { EventDetails, updateEventDetails } from '../../services/eventService';
import { fetchTicketsForEvent } from '../../services/bookingService';
import { describeFirestoreError } from '../../services/firestoreUtils';

const inputClass =
  'w-full px-3 py-2 text-xs bg-slate-950 border border-slate-800 rounded-lg text-white focus:outline-none focus:border-emerald-500';
const labelClass = 'block text-xs font-medium text-slate-300 mb-1';
const headingClass = 'text-xs font-semibold text-emerald-400 pt-2 border-t border-slate-800';

interface EventEditModalProps {
  event: EventItem;
  sessionCount: number;
  onClose: () => void;
  onSaved: () => void;
}

/** Edits an existing event. Mount it per use, so it starts from the event's current values. */
export const EventEditModal: React.FC<EventEditModalProps> = ({ event, sessionCount, onClose, onSaved }) => {
  const [form, setForm] = useState<EventDetails>({
    name: event.name,
    organizationName: event.organizationName,
    description: event.description,
    category: event.category,
    banner: event.banner,
    date: event.date,
    startTime: event.startTime,
    endTime: event.endTime,
    venue: event.venue,
    location: event.location,
    eventMode: event.eventMode,
    capacity: event.capacity,
    registrationDeadline: event.registrationDeadline,
    approvalRequired: event.approvalRequired,
    waitlistEnabled: event.waitlistEnabled,
    certificateSettings: event.certificateSettings,
  });
  const [tickets, setTickets] = useState<TicketType[] | null>(null);
  const [ticketCapacity, setTicketCapacity] = useState<Record<string, number>>({});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    fetchTicketsForEvent(event.id)
      .then((found) => {
        setTickets(found);
        setTicketCapacity(Object.fromEntries(found.map((t) => [t.id, t.capacity])));
      })
      .catch((err) => setError(describeFirestoreError(err)));
  }, [event.id]);

  const set = (fields: Partial<EventDetails>) => setForm((f) => ({ ...f, ...fields }));

  const field = (key: 'name' | 'organizationName' | 'category' | 'banner' | 'date' | 'startTime' | 'endTime' | 'venue' | 'location' | 'registrationDeadline', label: string, type = 'text') => (
    <div>
      <label htmlFor={`edit-${key}`} className={labelClass}>{label}</label>
      <input
        id={`edit-${key}`}
        type={type}
        value={form[key]}
        onChange={(e) => set({ [key]: e.target.value })}
        className={inputClass}
      />
    </div>
  );

  const problem = (): string | null => {
    if (!form.name.trim() || !form.organizationName.trim() || !form.date || !form.venue.trim()) {
      return 'Name, organizer, date and venue cannot be empty.';
    }
    if (!Number.isInteger(form.capacity) || form.capacity < 1) return 'Capacity must be a whole number above 0.';
    if (form.capacity < event.registeredCount) {
      return `${event.registeredCount} seats are already taken, so capacity cannot be lower than that.`;
    }
    for (const t of tickets ?? []) {
      const capacity = ticketCapacity[t.id];
      if (!Number.isInteger(capacity) || capacity < 1) return `Seats for "${t.name}" must be a whole number above 0.`;
      if (capacity < t.soldCount) return `"${t.name}" already has ${t.soldCount} seats taken.`;
    }
    return certificateSettingsError(form.certificateSettings, sessionCount);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!tickets) return;
    const issue = problem();
    if (issue) {
      setError(issue);
      return;
    }
    setSaving(true);
    setError('');
    try {
      await updateEventDetails(
        event,
        form,
        tickets.map((t) => ({ ticket: t, capacity: ticketCapacity[t.id] }))
      );
      onSaved();
      onClose();
    } catch (err) {
      console.error(err);
      setError(`Changes not saved: ${describeFirestoreError(err)}`);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal isOpen onClose={onClose} title="Edit event" subtitle={event.name} maxWidth="2xl">
      <form onSubmit={handleSubmit} className="space-y-4" noValidate>
        {field('name', 'Event name')}
        {field('organizationName', 'Organizer name (shown on the event, passes and certificates)')}
        <div>
          <label htmlFor="edit-description" className={labelClass}>Description</label>
          <textarea
            id="edit-description"
            rows={3}
            value={form.description}
            onChange={(e) => set({ description: e.target.value })}
            className={inputClass}
          />
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {field('category', 'Category')}
          {field('banner', 'Banner image URL')}
        </div>

        <h4 className={headingClass}>Date and place</h4>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          {field('date', 'Date', 'date')}
          {field('startTime', 'Starts')}
          {field('endTime', 'Ends')}
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          {field('venue', 'Venue')}
          {field('location', 'City / region')}
          <div>
            <label htmlFor="edit-mode" className={labelClass}>Mode</label>
            <select
              id="edit-mode"
              value={form.eventMode}
              onChange={(e) => set({ eventMode: e.target.value as EventItem['eventMode'] })}
              className={inputClass}
            >
              <option value="IN_PERSON">In person</option>
              <option value="HYBRID">Hybrid</option>
              <option value="ONLINE">Online</option>
            </select>
          </div>
        </div>

        <h4 className={headingClass}>Registration</h4>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label htmlFor="edit-capacity" className={labelClass}>Total capacity ({event.registeredCount} taken)</label>
            <input
              id="edit-capacity"
              type="number"
              min={1}
              value={form.capacity || ''}
              onChange={(e) => set({ capacity: Number(e.target.value) })}
              className={inputClass}
            />
          </div>
          {field('registrationDeadline', 'Registration closes', 'datetime-local')}
          {(tickets ?? []).map((t) => (
            <div key={t.id}>
              <label htmlFor={`edit-ticket-${t.id}`} className={labelClass}>
                Seats for "{t.name}" ({t.soldCount} taken)
              </label>
              <input
                id={`edit-ticket-${t.id}`}
                type="number"
                min={1}
                value={ticketCapacity[t.id] || ''}
                onChange={(e) => setTicketCapacity({ ...ticketCapacity, [t.id]: Number(e.target.value) })}
                className={inputClass}
              />
            </div>
          ))}
        </div>
        <div className="flex flex-wrap gap-5 text-xs text-slate-300">
          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={form.approvalRequired}
              onChange={(e) => set({ approvalRequired: e.target.checked })}
              className="rounded accent-emerald-500"
            />
            Approve each registration by hand
          </label>
          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={form.waitlistEnabled}
              onChange={(e) => set({ waitlistEnabled: e.target.checked })}
              className="rounded accent-emerald-500"
            />
            Waitlist when full
          </label>
        </div>
        <p className="text-[11px] text-slate-500">
          Changing approval affects new registrations only. People already waiting still need your approval.
        </p>

        <h4 className={headingClass}>Certificates</h4>
        <CertificateFields
          value={form.certificateSettings}
          onChange={(certificateSettings) => set({ certificateSettings })}
          sessionCount={sessionCount}
        />
        <p className="text-[11px] text-slate-500">Certificates already issued keep the details they were issued with.</p>

        {error && (
          <div role="alert" className="p-3 bg-rose-950/40 border border-rose-800/60 rounded-lg text-rose-300 text-xs">
            {error}
          </div>
        )}
        <div className="flex justify-end gap-2 pt-2">
          <button type="button" onClick={onClose} className="px-3 py-1.5 text-xs text-slate-400 hover:text-white">
            Cancel
          </button>
          <button
            type="submit"
            disabled={saving || !tickets}
            className="px-4 py-1.5 text-xs font-semibold text-slate-950 bg-emerald-400 hover:bg-emerald-300 disabled:opacity-40 rounded-lg"
          >
            {saving ? 'Saving...' : 'Save changes'}
          </button>
        </div>
      </form>
    </Modal>
  );
};
