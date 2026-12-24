import { collection, doc, getDoc, getDocs, query, setDoc, updateDoc, where } from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import { db, functions } from '../config/firebase';
import { Registration, TicketType } from '../types';
import { clean, fetchWhere } from './firestoreUtils';

/**
 * Anything that takes or releases a seat goes through Cloud Functions
 * (functions/src/booking.ts), which count seats in a transaction. The security
 * rules reject the same writes when made directly from the browser.
 */
const registerForEventFn = httpsCallable<RegisterInput, Registration>(functions, 'registerForEvent');
const setRegistrationStatusFn = httpsCallable<{ registrationId: string; status: string; reason?: string }, unknown>(
  functions,
  'setRegistrationStatus'
);
const promoteWaitlistedFn = httpsCallable<
  { eventId: string },
  { promoted: { registrationId: string; attendeeName: string; paymentDue: boolean } | null }
>(functions, 'promoteWaitlisted');

export async function fetchTicketsForEvent(eventId: string): Promise<TicketType[]> {
  const tickets = await fetchWhere<TicketType>('tickets', 'eventId', eventId);
  return tickets.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

export async function createTicket(ticket: Omit<TicketType, 'id' | 'createdAt' | 'soldCount'>): Promise<TicketType> {
  const ref = doc(collection(db, 'tickets'));
  const created: TicketType = { ...ticket, id: ref.id, soldCount: 0, createdAt: new Date().toISOString() };
  await setDoc(ref, clean(created));
  return created;
}

/** All registrations for an event, newest first. For organizers and event staff. */
export async function fetchRegistrationsForEvent(eventId: string): Promise<Registration[]> {
  const regs = await fetchWhere<Registration>('registrations', 'eventId', eventId);
  return regs.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

/** The signed-in user's own registrations, newest first. */
export async function fetchRegistrationsForUser(userId: string): Promise<Registration[]> {
  const regs = await fetchWhere<Registration>('registrations', 'userId', userId);
  return regs.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

/** Looks a registration up by its document id, or by booking id within one event. */
export async function getRegistrationById(regId: string, eventId: string): Promise<Registration | null> {
  if (regId.startsWith('BK-')) {
    // The security rules only allow registration queries scoped to one event.
    const byBooking = await getDocs(
      query(collection(db, 'registrations'), where('eventId', '==', eventId), where('bookingId', '==', regId))
    );
    return byBooking.empty ? null : (byBooking.docs[0].data() as Registration);
  }
  if (!regId || regId.includes('/')) return null;
  const snap = await getDoc(doc(db, 'registrations', regId));
  return snap.exists() ? (snap.data() as Registration) : null;
}

/**
 * Persists the fields that attendance and certificate flows change on a
 * registration (physical status, certificate flags). Only the given fields are
 * sent, so check-in staff stay within what the security rules let them edit.
 */
export async function updateRegistrationFields(regId: string, fields: Partial<Registration>): Promise<void> {
  await updateDoc(doc(db, 'registrations', regId), clean(fields));
}

export interface RegisterInput {
  eventId: string;
  ticketId: string;
  attendeeName: string;
  attendeeEmail: string;
  attendeePhone: string;
  attendeeDept?: string;
  attendeeCollege?: string;
  teamName?: string;
  teamMembers?: { name: string; email: string; phone?: string }[];
  customFieldsData: Record<string, any>;
}

/** Books a seat, or a waitlist place when the event is full. The server decides the status and price. */
export async function submitRegistration(input: RegisterInput): Promise<Registration> {
  return (await registerForEventFn(clean(input))).data;
}

export async function updateRegistrationStatus(
  registrationId: string,
  status: 'APPROVED' | 'REJECTED' | 'CANCELLED',
  reason?: string
): Promise<void> {
  await setRegistrationStatusFn(clean({ registrationId, status, reason }));
}

/** Gives the next person on the waitlist a seat, held until they pay if the ticket has a price. Null if nobody is waiting. */
export async function promoteWaitlistedRegistration(
  eventId: string
): Promise<{ attendeeName: string; paymentDue: boolean } | null> {
  return (await promoteWaitlistedFn({ eventId })).data.promoted;
}

/** Message for a failed booking call. The functions send readable messages, except when they crash or cannot be reached. */
export function describeBookingError(err: unknown): string {
  const code = (err as { code?: string })?.code || '';
  if (code === 'functions/internal') {
    return 'The booking service could not be reached. Please try again shortly.';
  }
  // The SDK appends the HTTP status, as in "Sold out. [429]".
  return (err as Error)?.message?.replace(/ \[\d{3}\]$/, '') || 'Something went wrong. Please try again.';
}
