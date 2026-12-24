import { createHash, randomInt } from 'node:crypto';
import { FieldValue, Firestore, Transaction, DocumentReference, DocumentSnapshot } from 'firebase-admin/firestore';
import { HttpsError } from 'firebase-functions/v2/https';
import { parseLocalDateTime } from './dateTime.js';

/**
 * Everything that changes who holds a seat runs here, inside a Firestore
 * transaction, because the security rules cannot count tickets.
 *
 * Counters kept by this file (clients are blocked from writing them):
 * - tickets/{id}.soldCount      registrations holding a seat (PENDING or APPROVED)
 * - tickets/{id}.waitlistCount  registrations currently WAITLISTED on the ticket
 * - events/{id}.registeredCount same as soldCount, across all of the event's tickets
 * - events/{id}.waitlistSeq     last waitlist number handed out
 *
 * One registration is one seat, including for a team.
 *
 * A seat on a priced ticket stays PENDING, with a paymentStatus, until the
 * organizer confirms the money arrived (payments.ts). Free tickets have no
 * paymentStatus.
 */

export type RegistrationStatus = 'PENDING' | 'APPROVED' | 'REJECTED' | 'WAITLISTED' | 'CANCELLED';

/**
 * DUE: seat held until paymentDueAt. SUBMITTED: the attendee says they paid.
 * RELEASED: the seat was given up unpaid.
 */
export type PaymentStatus = 'DUE' | 'SUBMITTED' | 'PAID' | 'RELEASED' | 'REFUND_DUE' | 'REFUNDED';

export const HOLD_MINUTES = 30;
/** Longer, because nothing tells people the moment this happens: promoted from the waitlist, or payment not found. */
export const LONG_HOLD_MINUTES = 24 * 60;

export interface RegisterRequest {
  eventId?: unknown;
  ticketId?: unknown;
  attendeeName?: unknown;
  attendeeEmail?: unknown;
  attendeePhone?: unknown;
  attendeeDept?: unknown;
  attendeeCollege?: unknown;
  teamName?: unknown;
  teamMembers?: unknown;
  customFieldsData?: unknown;
}

const TX_OPTIONS = { maxAttempts: 15 };
// No 0/O, 1/I/L, so a booking id can be read aloud at the door.
const BOOKING_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

const holdsSeat = (status: unknown) => status === 'PENDING' || status === 'APPROVED';

function newBookingId(): string {
  let id = 'BK-';
  for (let i = 0; i < 8; i++) id += BOOKING_ALPHABET[randomInt(BOOKING_ALPHABET.length)];
  return id;
}

/** One registration per account per event: the same pair always maps to the same document. */
export function registrationIdFor(eventId: string, uid: string): string {
  return `reg_${createHash('sha256').update(`${eventId}|${uid}`).digest('hex').slice(0, 24)}`;
}

export function docId(value: unknown, name: string): string {
  if (typeof value !== 'string' || !value || value.length > 200 || value.includes('/')) {
    throw new HttpsError('invalid-argument', `${name} is required.`);
  }
  return value;
}

export function text(value: unknown, label: string, max: number, required = false): string | undefined {
  if (value !== undefined && value !== null && typeof value !== 'string') {
    throw new HttpsError('invalid-argument', `${label} is not valid.`);
  }
  const trimmed = (value ?? '').trim();
  if (!trimmed) {
    if (required) throw new HttpsError('invalid-argument', `${label} is required.`);
    return undefined;
  }
  if (trimmed.length > max) throw new HttpsError('invalid-argument', `${label} is too long.`);
  return trimmed;
}

function email(value: unknown, label: string): string {
  const v = text(value, label, 254, true)!;
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) throw new HttpsError('invalid-argument', `${label} is not a valid email.`);
  return v;
}

function withoutUndefined<T extends object>(obj: T): T {
  return Object.fromEntries(Object.entries(obj).filter(([, v]) => v !== undefined)) as T;
}

export async function inTransaction<T>(db: Firestore, fn: (tx: Transaction) => Promise<T>): Promise<T> {
  try {
    return await db.runTransaction(fn, TX_OPTIONS);
  } catch (err) {
    // 10 = ABORTED: still contended after every retry. Nothing was written.
    if ((err as { code?: unknown }).code === 10) {
      throw new HttpsError('unavailable', 'A lot of people are registering right now. Please try again.');
    }
    throw err;
  }
}

const queues = new Map<string, Promise<unknown>>();

/**
 * Runs tasks with the same key one after another in this process. Every booking
 * for an event updates the same two documents, so a burst of parallel
 * transactions mostly aborts and backs off: 150 at once took minutes. Taking
 * turns drains the same burst in seconds. This is for speed only; the
 * transaction is what prevents overselling, also across processes.
 */
function takeTurns<T>(key: string, task: () => Promise<T>): Promise<T> {
  const run = (queues.get(key) ?? Promise.resolve()).then(task);
  const settled = run.catch(() => undefined).then(() => {
    if (queues.get(key) === settled) queues.delete(key);
  });
  queues.set(key, settled);
  return run;
}

export function hasSeat(event: DocumentSnapshot, ticket: DocumentSnapshot): boolean {
  return (
    (ticket.get('soldCount') ?? 0) < (ticket.get('capacity') ?? 0) &&
    (event.get('registeredCount') ?? 0) < (event.get('capacity') ?? 0)
  );
}

const UPI_ID = /^[A-Za-z0-9._-]{2,256}@[A-Za-z][A-Za-z0-9]{1,63}$/;

export const minutesFromNow = (minutes: number) => new Date(Date.now() + minutes * 60_000).toISOString();

const isUnpaid = (reg: DocumentSnapshot) => (reg.get('pricePaid') ?? 0) > 0 && reg.get('paymentStatus') !== 'PAID';

/** Refuses a QR pass for a registration that still has to be paid for. */
export function assertPassAllowed(reg: DocumentSnapshot) {
  if (isUnpaid(reg)) {
    throw new HttpsError('failed-precondition', 'Your pass is issued once the organizer confirms your payment.');
  }
}

/** The payment fields of a seat that now has to be paid for. The payee is copied, so later edits do not affect it. */
async function requestPayment(tx: Transaction, db: Firestore, eventId: string, holdMinutes: number) {
  const settings = await tx.get(db.collection('paymentSettings').doc(eventId));
  const upiId = settings.get('upiId');
  if (typeof upiId !== 'string' || !UPI_ID.test(upiId)) {
    throw new HttpsError('failed-precondition', 'The organizer has not set up payments for this event yet.');
  }
  return {
    paymentStatus: 'DUE' as PaymentStatus,
    paymentDueAt: minutesFromNow(holdMinutes),
    payeeUpiId: upiId,
    payeeName: String(settings.get('payeeName') || 'Event organizer'),
  };
}

function readPrice(ticket: DocumentSnapshot): number {
  const price = ticket.get('price') ?? 0;
  if (typeof price !== 'number' || !Number.isFinite(price) || price < 0) {
    throw new HttpsError('failed-precondition', 'This ticket has no valid price. Please tell the organizer.');
  }
  return Math.round(price * 100) / 100;
}

function readTeam(event: DocumentSnapshot, input: RegisterRequest) {
  if (!event.get('isTeamEvent')) return { isTeam: false };
  const teamName = text(input.teamName, 'Team name', 100, true);
  const members = Array.isArray(input.teamMembers) ? input.teamMembers : [];
  const min = event.get('minTeamSize') ?? 1;
  const max = event.get('maxTeamSize') ?? 20;
  if (members.length < min || members.length > max) {
    throw new HttpsError('invalid-argument', `Teams need ${min} to ${max} members.`);
  }
  return {
    isTeam: true,
    isTeamLeader: true,
    teamName,
    teamMembers: members.map((m, i) =>
      withoutUndefined({
        name: text(m?.name, `Member ${i + 1} name`, 200, true)!,
        email: email(m?.email, `Member ${i + 1} email`),
        phone: text(m?.phone, `Member ${i + 1} phone`, 30),
      })
    ),
  };
}

/** Keeps only the answers the organizer asked for, and checks the required ones. */
function readCustomFields(event: DocumentSnapshot, raw: unknown): Record<string, string | boolean> {
  const answers = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const out: Record<string, string | boolean> = {};
  for (const field of (event.get('customFormFields') ?? []) as { id: string; label: string; required: boolean }[]) {
    const value = answers[field.id];
    if (typeof value === 'boolean') {
      if (field.required && !value) throw new HttpsError('invalid-argument', `${field.label} is required.`);
      out[field.id] = value;
      continue;
    }
    const answer = text(typeof value === 'number' ? String(value) : value, field.label, 2000, field.required);
    if (answer !== undefined) out[field.id] = answer;
  }
  return out;
}

function assertRegistrationOpen(event: DocumentSnapshot, ticket: DocumentSnapshot, now: number) {
  if (event.get('publishedStatus') !== 'REGISTRATION_OPEN') {
    throw new HttpsError('failed-precondition', 'Registration is not open for this event.');
  }
  const zone = event.get('timezone');
  const deadline = parseLocalDateTime(event.get('registrationDeadline'), zone);
  if (deadline !== null && now > deadline) {
    throw new HttpsError('failed-precondition', 'The registration deadline has passed.');
  }
  if (!ticket.exists || ticket.get('eventId') !== event.id) {
    throw new HttpsError('not-found', 'This ticket does not exist.');
  }
  const start = parseLocalDateTime(ticket.get('saleStart'), zone);
  const end = parseLocalDateTime(ticket.get('saleEnd'), zone);
  if (ticket.get('active') === false || (start !== null && now < start) || (end !== null && now > end)) {
    throw new HttpsError('failed-precondition', 'This ticket is not on sale.');
  }
}

export async function registerForEvent(db: Firestore, uid: string, input: RegisterRequest) {
  return takeTurns(docId(input.eventId, 'eventId'), () => bookSeat(db, uid, input));
}

/** One booking. Exported for tests; use registerForEvent, which also handles bursts. */
export async function bookSeat(db: Firestore, uid: string, input: RegisterRequest) {
  const eventId = docId(input.eventId, 'eventId');
  const ticketId = docId(input.ticketId, 'ticketId');
  const attendee = {
    attendeeName: text(input.attendeeName, 'Name', 200, true)!,
    attendeeEmail: email(input.attendeeEmail, 'Email'),
    attendeePhone: text(input.attendeePhone, 'Phone', 30, true)!,
    attendeeDept: text(input.attendeeDept, 'Department', 200),
    attendeeCollege: text(input.attendeeCollege, 'College', 200),
  };

  const eventRef = db.collection('events').doc(eventId);
  const ticketRef = db.collection('tickets').doc(ticketId);
  const regRef = db.collection('registrations').doc(registrationIdFor(eventId, uid));

  return inTransaction(db, async (tx) => {
    const [event, ticket, existing] = await tx.getAll(eventRef, ticketRef, regRef);
    if (!event.exists) throw new HttpsError('not-found', 'This event does not exist.');
    if (existing.exists && existing.get('status') !== 'CANCELLED') {
      throw new HttpsError(
        'already-exists',
        existing.get('status') === 'REJECTED'
          ? 'The organizer declined your registration for this event.'
          : 'You are already registered for this event. See My Passes.'
      );
    }
    if (existing.get('paymentStatus') === 'REFUND_DUE') {
      throw new HttpsError('failed-precondition', 'Your last booking is waiting for its refund. Please ask the organizer.');
    }
    assertRegistrationOpen(event, ticket, Date.now());
    const team = readTeam(event, input);
    const customFieldsData = readCustomFields(event, input.customFieldsData);

    // People already waiting for this ticket go before a newcomer when a seat frees up.
    const seated = hasSeat(event, ticket) && !(ticket.get('waitlistCount') > 0);
    if (!seated && !event.get('waitlistEnabled')) {
      throw new HttpsError('resource-exhausted', 'Sorry, this ticket is sold out.');
    }
    const price = readPrice(ticket);
    const payment = seated && price > 0 ? await requestPayment(tx, db, eventId, HOLD_MINUTES) : {};
    const status: RegistrationStatus = !seated
      ? 'WAITLISTED'
      : price > 0 || event.get('approvalRequired')
        ? 'PENDING'
        : 'APPROVED';
    const waitlistNumber = seated ? undefined : (event.get('waitlistSeq') ?? 0) + 1;

    const now = new Date().toISOString();
    const registration = withoutUndefined({
      id: regRef.id,
      bookingId: newBookingId(),
      eventId,
      ticketId,
      ticketName: ticket.get('name') as string,
      pricePaid: price,
      userId: uid,
      ...attendee,
      ...team,
      customFieldsData,
      status,
      ...payment,
      waitlistNumber,
      physicalStatus: 'NOT_CHECKED_IN',
      qrPayload: '',
      certificateEligible: false,
      certificateIssued: false,
      createdAt: now,
      updatedAt: now,
    });

    tx.set(regRef, registration);
    if (seated) {
      tx.update(ticketRef, { soldCount: FieldValue.increment(1) });
      tx.update(eventRef, { registeredCount: FieldValue.increment(1) });
    } else {
      tx.update(ticketRef, { waitlistCount: FieldValue.increment(1) });
      tx.update(eventRef, { waitlistSeq: waitlistNumber });
    }
    return registration;
  });
}

/** Mirrors canReviewRegistrations() in firestore.rules. */
async function canReview(tx: Transaction, db: Firestore, uid: string, event: DocumentSnapshot): Promise<boolean> {
  if (event.get('organizerId') === uid) return true;
  const [user, staff] = await tx.getAll(
    db.collection('users').doc(uid),
    db.collection('eventStaff').doc(`${event.id}_${uid}`)
  );
  if (user.get('role') === 'ADMIN') return true;
  const permissions: string[] = staff.get('permissions') ?? [];
  return ['FULL_ACCESS', 'APPROVE_REGISTRATION', 'REJECT_REGISTRATION'].some((p) => permissions.includes(p));
}

/** Writes a status change and moves the seat and waitlist counters with it. */
export function applyStatus(
  tx: Transaction,
  reg: DocumentSnapshot,
  event: DocumentSnapshot,
  ticket: DocumentSnapshot,
  status: RegistrationStatus,
  extra: Record<string, unknown> = {}
) {
  const from = reg.get('status');
  const seatChange = Number(holdsSeat(status)) - Number(holdsSeat(from));
  if (seatChange > 0 && !hasSeat(event, ticket)) {
    throw new HttpsError('resource-exhausted', 'No seats are left for this ticket.');
  }

  tx.update(reg.ref, {
    status,
    rejectionReason: FieldValue.delete(),
    waitlistNumber: FieldValue.delete(),
    updatedAt: new Date().toISOString(),
    ...extra,
  });
  const ticketChange: Record<string, FieldValue> = {};
  if (seatChange) ticketChange.soldCount = FieldValue.increment(seatChange);
  if (from === 'WAITLISTED') ticketChange.waitlistCount = FieldValue.increment(-1);
  if (ticket.exists && Object.keys(ticketChange).length) tx.update(ticket.ref, ticketChange);
  if (seatChange) tx.update(event.ref, { registeredCount: FieldValue.increment(seatChange) });
}

/** What a rejected or cancelled registration owes, or is owed. */
export function closePayment(reg: DocumentSnapshot): Record<string, unknown> {
  const from = reg.get('paymentStatus') as PaymentStatus | undefined;
  if (from === 'PAID') return { paymentStatus: 'REFUND_DUE' };
  if (from === 'DUE') return { paymentStatus: 'RELEASED', paymentDueAt: FieldValue.delete() };
  return {};
}

/**
 * Approve, reject or cancel. Registration staff can do all three; the attendee
 * can only cancel their own, and only before they have checked in.
 */
export async function setRegistrationStatus(
  db: Firestore,
  uid: string,
  input: { registrationId?: unknown; status?: unknown; reason?: unknown }
) {
  const regRef = db.collection('registrations').doc(docId(input.registrationId, 'registrationId'));
  const status = input.status as RegistrationStatus;
  if (!['APPROVED', 'REJECTED', 'CANCELLED'].includes(status)) {
    throw new HttpsError('invalid-argument', 'Status must be APPROVED, REJECTED or CANCELLED.');
  }
  const reason = text(input.reason, 'Reason', 1000);

  return inTransaction(db, async (tx) => {
    const reg = await tx.get(regRef);
    // Same answer for missing and forbidden, so ids cannot be probed.
    const denied = new HttpsError('permission-denied', 'You cannot change this registration.');
    if (!reg.exists) throw denied;
    const [event, ticket] = await tx.getAll(
      db.collection('events').doc(reg.get('eventId')),
      db.collection('tickets').doc(reg.get('ticketId'))
    );
    if (!event.exists) throw denied;

    if (!(await canReview(tx, db, uid, event))) {
      if (reg.get('userId') !== uid || status !== 'CANCELLED') throw denied;
      if (reg.get('physicalStatus') !== 'NOT_CHECKED_IN') {
        throw new HttpsError('failed-precondition', 'You have already checked in, so this cannot be cancelled.');
      }
      if (reg.get('status') === 'REJECTED') throw denied;
      if (['SUBMITTED', 'PAID'].includes(reg.get('paymentStatus'))) {
        throw new HttpsError('failed-precondition', 'You have paid for this ticket. Ask the organizer to cancel and refund it.');
      }
    }
    if (reg.get('status') !== status) {
      if (status === 'APPROVED' && isUnpaid(reg)) {
        throw new HttpsError('failed-precondition', 'This ticket has not been paid for. Confirm the payment instead.');
      }
      // Closing it now would lose track of money that may have arrived.
      if (status !== 'APPROVED' && reg.get('paymentStatus') === 'SUBMITTED') {
        throw new HttpsError('failed-precondition', 'This attendee says they have paid. Confirm the payment or mark it not received first.');
      }
      applyStatus(tx, reg, event, ticket, status, {
        ...(status === 'APPROVED' ? {} : closePayment(reg)),
        ...(status === 'REJECTED' && reason ? { rejectionReason: reason } : {}),
      });
    }
    return { registrationId: reg.id, status };
  });
}

/** Gives a free seat to the longest-waiting attendee: approved if free, or held until they pay. */
export async function promoteWaitlisted(db: Firestore, uid: string, input: { eventId?: unknown }) {
  const eventRef = db.collection('events').doc(docId(input.eventId, 'eventId'));

  return inTransaction(db, async (tx) => {
    const event = await tx.get(eventRef);
    if (!event.exists || !(await canReview(tx, db, uid, event))) {
      throw new HttpsError('permission-denied', 'You cannot manage registrations for this event.');
    }
    const waiting = await tx.get(
      db.collection('registrations').where('eventId', '==', event.id).where('status', '==', 'WAITLISTED')
    );
    if (waiting.empty) return { promoted: null };

    const queue = waiting.docs.sort((a, b) => (a.get('waitlistNumber') ?? 0) - (b.get('waitlistNumber') ?? 0));
    const ticketRefs = new Map<string, DocumentReference>();
    queue.forEach((r) => ticketRefs.set(r.get('ticketId'), db.collection('tickets').doc(r.get('ticketId'))));
    const tickets = new Map((await tx.getAll(...ticketRefs.values())).map((t) => [t.id, t]));

    const next = queue.find((r) => hasSeat(event, tickets.get(r.get('ticketId'))!));
    if (!next) {
      throw new HttpsError('resource-exhausted', 'No seats are free yet.');
    }
    const paymentDue = isUnpaid(next);
    const payment = paymentDue ? await requestPayment(tx, db, event.id, LONG_HOLD_MINUTES) : {};
    applyStatus(tx, next, event, tickets.get(next.get('ticketId'))!, paymentDue ? 'PENDING' : 'APPROVED', payment);
    return { promoted: { registrationId: next.id, attendeeName: next.get('attendeeName') as string, paymentDue } };
  });
}
