import { collection, doc, getDoc, getDocs, query, setDoc, updateDoc, where, writeBatch } from 'firebase/firestore';
import { db } from '../config/firebase';
import { AttendanceBlock, EventItem, EventStatus, TicketType, UserProfile } from '../types';
import { fetchTicketsForEvent } from './bookingService';
import { clean, fetchWhere } from './firestoreUtils';

/** Statuses the security rules let everyone read; everything except DRAFT. */
const PUBLIC_STATUSES: EventStatus[] = [
  'PUBLISHED',
  'REGISTRATION_OPEN',
  'REGISTRATION_CLOSED',
  'ONGOING',
  'COMPLETED',
  'CANCELLED',
];

const newestFirst = (a: EventItem, b: EventItem) => b.createdAt.localeCompare(a.createdAt);

/** Events shown in the public catalog. */
export async function fetchPublicEvents(): Promise<EventItem[]> {
  const snap = await getDocs(query(collection(db, 'events'), where('publishedStatus', 'in', PUBLIC_STATUSES)));
  return snap.docs.map((d) => d.data() as EventItem).sort(newestFirst);
}

/** Events the user runs, drafts included: their own, or every event for an admin. */
export async function fetchManagedEvents(user: UserProfile): Promise<EventItem[]> {
  const events =
    user.role === 'ADMIN'
      ? (await getDocs(collection(db, 'events'))).docs.map((d) => d.data() as EventItem)
      : await fetchWhere<EventItem>('events', 'organizerId', user.id);
  return events.sort(newestFirst);
}

export async function getEventById(eventId: string): Promise<EventItem | null> {
  const snap = await getDoc(doc(db, 'events', eventId));
  return snap.exists() ? (snap.data() as EventItem) : null;
}

export async function createEvent(
  eventData: Omit<EventItem, 'id' | 'createdAt' | 'updatedAt' | 'registeredCount' | 'checkedInCount'>
): Promise<EventItem> {
  const ref = doc(collection(db, 'events'));
  const now = new Date().toISOString();
  const newEvent: EventItem = {
    ...eventData,
    id: ref.id,
    registeredCount: 0,
    checkedInCount: 0,
    createdAt: now,
    updatedAt: now,
  };
  await setDoc(ref, clean(newEvent));
  return newEvent;
}

/** Copies an event as a draft, with its tickets and attendance blocks but none of its registrations. */
export async function duplicateEvent(source: EventItem, newOrganizerId: string): Promise<EventItem> {
  const [tickets, blocks] = await Promise.all([
    fetchTicketsForEvent(source.id),
    fetchWhere<AttendanceBlock>('attendanceBlocks', 'eventId', source.id),
  ]);

  // waitlistSeq is a server-kept counter on the source document; a copy starts without one.
  const { waitlistSeq: _waitlistSeq, ...settings } = source as EventItem & { waitlistSeq?: number };
  const cloned = await createEvent({
    ...settings,
    organizerId: newOrganizerId,
    name: `${source.name} (Copy)`,
    slug: `${source.slug}-copy-${Date.now().toString().slice(-4)}`,
    publishedStatus: 'DRAFT',
  });

  const batch = writeBatch(db);
  tickets.forEach((t) => {
    const { waitlistCount: _waitlistCount, ...ticket } = t as TicketType & { waitlistCount?: number };
    const ref = doc(collection(db, 'tickets'));
    batch.set(ref, clean({ ...ticket, id: ref.id, eventId: cloned.id, soldCount: 0 }));
  });
  blocks.forEach((b) => {
    const ref = doc(collection(db, 'attendanceBlocks'));
    batch.set(ref, clean({ ...b, id: ref.id, eventId: cloned.id, isActive: b.order === 1, isClosed: false, totalPresent: 0 }));
  });
  await batch.commit();
  return cloned;
}

export async function changeEventStatus(eventId: string, status: EventStatus): Promise<void> {
  await updateDoc(doc(db, 'events', eventId), { publishedStatus: status, updatedAt: new Date().toISOString() });
}

/** What an organizer can change on an event after creating it. */
export type EventDetails = Pick<
  EventItem,
  | 'name'
  | 'organizationName'
  | 'description'
  | 'category'
  | 'banner'
  | 'date'
  | 'startTime'
  | 'endTime'
  | 'venue'
  | 'location'
  | 'eventMode'
  | 'capacity'
  | 'registrationDeadline'
  | 'approvalRequired'
  | 'waitlistEnabled'
  | 'certificateSettings'
>;

/**
 * Saves edits to an event and its ticket seats together. A ticket whose sale
 * ended at the old registration deadline moves to the new one, so that
 * extending the deadline really does keep registration open.
 */
export async function updateEventDetails(
  event: EventItem,
  details: EventDetails,
  tickets: { ticket: TicketType; capacity: number }[]
): Promise<void> {
  const organizationName = details.organizationName.trim();
  const batch = writeBatch(db);
  batch.update(
    doc(db, 'events', event.id),
    clean({
      ...details,
      name: details.name.trim(),
      organizationName,
      certificateSettings: { ...details.certificateSettings, organizationName },
      updatedAt: new Date().toISOString(),
    })
  );
  tickets.forEach(({ ticket, capacity }) => {
    batch.update(doc(db, 'tickets', ticket.id), {
      capacity,
      ...(ticket.saleEnd === event.registrationDeadline ? { saleEnd: details.registrationDeadline } : {}),
    });
  });
  await batch.commit();
}
