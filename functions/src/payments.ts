import { DocumentSnapshot, FieldValue, Firestore, Transaction } from 'firebase-admin/firestore';
import { HttpsError } from 'firebase-functions/v2/https';
import { applyStatus, closePayment, docId, inTransaction, LONG_HOLD_MINUTES, minutesFromNow, text } from './booking.js';

/**
 * UPI payments that go straight to the organizer. EasyBook never sees the
 * money: the attendee reports the reference number, and the organizer checks it
 * against their bank or UPI app before confirming.
 *
 * paymentReferences/{reference} records who used a reference number, so that
 * one payment cannot pay for two tickets. Clients cannot read or write it.
 */

async function loadContext(tx: Transaction, db: Firestore, registrationId: unknown) {
  // Same answer for missing and forbidden, so ids cannot be probed.
  const denied = new HttpsError('permission-denied', 'You cannot change this payment.');
  const reg = await tx.get(db.collection('registrations').doc(docId(registrationId, 'registrationId')));
  if (!reg.exists) throw denied;
  const [event, ticket] = await tx.getAll(
    db.collection('events').doc(reg.get('eventId')),
    db.collection('tickets').doc(reg.get('ticketId'))
  );
  if (!event.exists) throw denied;
  return { reg, event, ticket, denied };
}

/** Mirrors hasFullEventAccess() in firestore.rules. */
async function canManagePayments(tx: Transaction, db: Firestore, uid: string, event: DocumentSnapshot) {
  if (event.get('organizerId') === uid) return true;
  const [user, staff] = await tx.getAll(
    db.collection('users').doc(uid),
    db.collection('eventStaff').doc(`${event.id}_${uid}`)
  );
  return user.get('role') === 'ADMIN' || (staff.get('permissions') ?? []).includes('FULL_ACCESS');
}

/** Records the attendee's 12-digit UPI reference. The seat is then held until the organizer decides. */
export async function submitPayment(
  db: Firestore,
  uid: string,
  input: { registrationId?: unknown; reference?: unknown }
) {
  const reference = text(input.reference, 'UPI reference number', 40, true)!.replace(/\s/g, '');
  if (!/^\d{12}$/.test(reference)) {
    throw new HttpsError('invalid-argument', 'Enter the 12-digit UPI reference number (UTR) shown in your payment app.');
  }
  const referenceRef = db.collection('paymentReferences').doc(reference);

  return inTransaction(db, async (tx) => {
    const { reg, event, ticket, denied } = await loadContext(tx, db, input.registrationId);
    if (reg.get('userId') !== uid) throw denied;
    const used = await tx.get(referenceRef);

    const from = reg.get('paymentStatus');
    if (from === 'SUBMITTED' && reg.get('paymentReference') === reference) return { paymentStatus: 'SUBMITTED' };
    // RELEASED is allowed for someone who paid just before their hold ran out.
    const late = from === 'RELEASED' && reg.get('status') === 'CANCELLED';
    if (from !== 'DUE' && !late) {
      throw new HttpsError('failed-precondition', 'This booking is not waiting for a payment.');
    }
    if (used.exists && (used.get('registrationId') !== reg.id || used.get('confirmed'))) {
      throw new HttpsError('already-exists', 'This reference number has already been used for another booking.');
    }

    const now = new Date().toISOString();
    try {
      applyStatus(tx, reg, event, ticket, 'PENDING', {
        paymentStatus: 'SUBMITTED',
        paymentReference: reference,
        paymentSubmittedAt: now,
        paymentDueAt: FieldValue.delete(),
        paymentNote: FieldValue.delete(),
      });
    } catch (err) {
      if (late && (err as { code?: string }).code === 'resource-exhausted') {
        throw new HttpsError(
          'resource-exhausted',
          'Your seat was released and the ticket is now full. If you have paid, ask the organizer for a refund.'
        );
      }
      throw err;
    }
    tx.set(referenceRef, {
      registrationId: reg.id,
      bookingId: reg.get('bookingId'),
      eventId: event.id,
      amount: reg.get('pricePaid'),
      submittedAt: now,
      confirmed: false,
    });
    return { paymentStatus: 'SUBMITTED' };
  });
}

/**
 * CONFIRM: the money arrived; approves the registration, which also counts as
 *   the organizer's approval. Works without a reference, for example for cash.
 * NOT_RECEIVED: the money is not there; the attendee can send a corrected reference.
 * REFUNDED: the organizer has sent the money back.
 */
export async function reviewPayment(
  db: Firestore,
  uid: string,
  input: { registrationId?: unknown; action?: unknown }
) {
  const action = input.action;
  if (action !== 'CONFIRM' && action !== 'NOT_RECEIVED' && action !== 'REFUNDED') {
    throw new HttpsError('invalid-argument', 'Action must be CONFIRM, NOT_RECEIVED or REFUNDED.');
  }

  return inTransaction(db, async (tx) => {
    const { reg, event, ticket, denied } = await loadContext(tx, db, input.registrationId);
    if (!(await canManagePayments(tx, db, uid, event))) throw denied;

    const from = reg.get('paymentStatus');
    const now = new Date().toISOString();
    const reference = reg.get('paymentReference');
    const referenceRef = reference ? db.collection('paymentReferences').doc(reference) : null;
    const wrongState = new HttpsError('failed-precondition', 'This payment has changed. Refresh and try again.');

    if (action === 'CONFIRM') {
      if (from === 'PAID') return { paymentStatus: 'PAID' };
      if (!['DUE', 'SUBMITTED', 'RELEASED'].includes(from)) throw wrongState;
      applyStatus(tx, reg, event, ticket, 'APPROVED', {
        paymentStatus: 'PAID',
        paymentConfirmedAt: now,
        paymentConfirmedBy: uid,
        paymentDueAt: FieldValue.delete(),
        paymentNote: FieldValue.delete(),
      });
      if (from === 'SUBMITTED' && referenceRef) {
        tx.set(referenceRef, { confirmed: true, confirmedBy: uid, confirmedAt: now }, { merge: true });
      }
      return { paymentStatus: 'PAID' };
    }

    if (action === 'NOT_RECEIVED') {
      if (from !== 'SUBMITTED') throw wrongState;
      tx.update(reg.ref, {
        paymentStatus: 'DUE',
        paymentDueAt: minutesFromNow(LONG_HOLD_MINUTES),
        paymentNote: `The organizer could not find a payment with reference ${reference}. Check the number and send it again.`,
        paymentReference: FieldValue.delete(),
        updatedAt: now,
      });
      // Frees the number, in case it was a typo of someone else's.
      if (referenceRef) tx.delete(referenceRef);
      return { paymentStatus: 'DUE' };
    }

    if (from === 'REFUNDED') return { paymentStatus: 'REFUNDED' };
    if (from !== 'REFUND_DUE') throw wrongState;
    tx.update(reg.ref, { paymentStatus: 'REFUNDED', refundedAt: now, refundedBy: uid, updatedAt: now });
    if (referenceRef) tx.set(referenceRef, { refundedBy: uid, refundedAt: now }, { merge: true });
    return { paymentStatus: 'REFUNDED' };
  });
}

/** Cancels bookings whose payment time ran out. Only DUE registrations have a paymentDueAt. */
export async function releaseUnpaidSeats(db: Firestore, now = new Date().toISOString()): Promise<number> {
  const overdue = await db.collection('registrations').where('paymentDueAt', '<=', now).limit(300).get();
  let released = 0;
  // One at a time: they mostly update the same event and ticket.
  for (const { id } of overdue.docs) {
    try {
      const done = await inTransaction(db, async (tx) => {
        const { reg, event, ticket } = await loadContext(tx, db, id);
        const dueAt = reg.get('paymentDueAt');
        // The attendee may have paid since the query ran.
        if (reg.get('paymentStatus') !== 'DUE' || !dueAt || dueAt > now) return false;
        applyStatus(tx, reg, event, ticket, 'CANCELLED', closePayment(reg));
        return true;
      });
      if (done) released++;
    } catch (err) {
      console.error(`Could not release unpaid registration ${id}:`, err);
    }
  }
  return released;
}
