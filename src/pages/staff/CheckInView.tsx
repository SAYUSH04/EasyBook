import React, { useEffect, useState } from 'react';
import { AttendanceWorkspace } from '../../components/attendance/AttendanceWorkspace';
import { EmptyState } from '../../components/common/EmptyState';
import { useAuth } from '../../context/AuthContext';
import { getEventById } from '../../services/eventService';
import { describeFirestoreError } from '../../services/firestoreUtils';
import { fetchCheckInAssignments } from '../../services/staffService';
import { EventItem } from '../../types';
import { formatDate } from '../../utils/formatters';

interface Assignment {
  event: EventItem;
  permissions: string[];
}

/** Check-in for volunteers: only the events they are assigned to, with only what they may do there. */
export const CheckInView: React.FC = () => {
  const { currentUser } = useAuth();
  const [assignments, setAssignments] = useState<Assignment[]>([]);
  const [selectedId, setSelectedId] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = async () => {
    if (!currentUser) return;
    setLoading(true);
    setError('');
    try {
      const staff = await fetchCheckInAssignments(currentUser.id);
      const found = await Promise.all(
        staff.map(async (s) => ({ event: await getEventById(s.eventId), permissions: s.permissions }))
      );
      const usable = found
        .filter((a): a is Assignment => a.event !== null)
        .sort((a, b) => a.event.date.localeCompare(b.event.date));
      setAssignments(usable);
      setSelectedId((id) => (usable.some((a) => a.event.id === id) ? id : (usable[0]?.event.id ?? '')));
    } catch (err) {
      console.error(err);
      setError(describeFirestoreError(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, [currentUser?.id]);

  const selected = assignments.find((a) => a.event.id === selectedId);

  return (
    <div className="page-in w-full max-w-4xl mx-auto px-4 sm:px-6 pt-6 pb-12 space-y-5">
      <div>
        <h1 className="text-2xl font-semibold">Check-in</h1>
        <p className="text-soft">Events you are helping to run.</p>
      </div>

      {loading ? (
        <p className="py-16 text-center text-soft">Loading your events...</p>
      ) : error ? (
        <p role="alert" className="py-16 text-center text-bad">Your events could not be loaded. {error}</p>
      ) : !selected ? (
        <EmptyState
          title="No check-in events yet"
          description="Ask the organizer to add you as staff using the email on this account, then check again."
          actionLabel="Check again"
          onAction={load}
        />
      ) : (
        <>
          <select
            aria-label="Event"
            value={selectedId}
            onChange={(e) => setSelectedId(e.target.value)}
            className="field sm:w-auto sm:pr-8 font-semibold"
          >
            {assignments.map(({ event }) => (
              <option key={event.id} value={event.id}>
                {event.name} ({formatDate(event.date)})
              </option>
            ))}
          </select>
          <AttendanceWorkspace key={selected.event.id} event={selected.event} staffPermissions={selected.permissions} />
        </>
      )}
    </div>
  );
};
