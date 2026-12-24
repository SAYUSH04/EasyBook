// Runs against the Firestore emulator: npm run test:booking (from the repo root).
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { assertPassAllowed, promoteWaitlisted, registerForEvent, setRegistrationStatus } from '../src/booking.js';
import { releaseUnpaidSeats, reviewPayment, submitPayment } from '../src/payments.js';

if (!process.env.FIRESTORE_EMULATOR_HOST) throw new Error('Start this with "npm run test:booking".');
// A project of its own, because test files run at the same time.
initializeApp({ projectId: 'easybook-payments-test' });
const db = getFirestore();

const UTR = '412345678901';
const code = (c: string) => (err: unknown) => (err as { code?: string }).code === c;
const reg = async (id: string) => (await db.doc(`registrations/${id}`).get()).data()!;
const sold = async () => (await db.doc('tickets/t1').get()).get('soldCount');
const book = (uid: string, over = {}) =>
  registerForEvent(db, uid, {
    eventId: 'ev', ticketId: 't1', attendeeName: 'Asha', attendeeEmail: 'asha@x.test', attendeePhone: '999', ...over,
  });
const pay = (uid: string, registrationId: string, reference = UTR) => submitPayment(db, uid, { registrationId, reference });
const review = (uid: string, registrationId: string, action: string) => reviewPayment(db, uid, { registrationId, action });
const later = () => new Date(Date.now() + 48 * 3600_000).toISOString();

async function seed(eventOver = {}, ticketOver = {}) {
  await db.doc('events/ev').set({
    id: 'ev', organizerId: 'org', publishedStatus: 'REGISTRATION_OPEN', approvalRequired: false, waitlistEnabled: false,
    capacity: 100, registeredCount: 0, timezone: 'Asia/Kolkata (IST)', registrationDeadline: '2999-01-01T00:00', ...eventOver,
  });
  await db.doc('tickets/t1').set({ id: 't1', eventId: 'ev', name: 'General', price: 199, capacity: 5, soldCount: 0, active: true, ...ticketOver });
  await db.doc('paymentSettings/ev').set({ upiId: 'club@okaxis', payeeName: 'Tech Club' });
}

beforeEach(async () => {
  for (const c of ['events', 'tickets', 'registrations', 'users', 'eventStaff', 'paymentSettings', 'paymentReferences']) {
    await db.recursiveDelete(db.collection(c));
  }
  await seed();
});

test('paid ticket: held, reported, confirmed, and only then a pass', async () => {
  const r = await book('a', { pricePaid: 0, paymentStatus: 'PAID', payeeUpiId: 'x@y' });
  assert.deepEqual([r.status, r.pricePaid, await sold()], ['PENDING', 199, 1]);
  const saved = await reg(r.id);
  assert.deepEqual([saved.paymentStatus, saved.payeeUpiId, saved.payeeName], ['DUE', 'club@okaxis', 'Tech Club']);
  assert.ok(saved.paymentDueAt > new Date().toISOString());
  const passFor = async () => assertPassAllowed(await db.doc(`registrations/${r.id}`).get());
  await assert.rejects(passFor(), code('failed-precondition'));

  await pay('a', r.id);
  await assert.rejects(passFor(), code('failed-precondition'));
  assert.equal(await releaseUnpaidSeats(db, later()), 0);

  await review('org', r.id, 'CONFIRM');
  const paid = await reg(r.id);
  assert.deepEqual([paid.status, paid.paymentStatus, paid.paymentConfirmedBy, await sold()], ['APPROVED', 'PAID', 'org', 1]);
  await passFor();
});

test('free tickets are unchanged and need no payment settings', async () => {
  await seed({}, { price: 0 });
  await db.doc('paymentSettings/ev').delete();
  const r = await book('a');
  assert.equal(r.status, 'APPROVED');
  assert.equal((await reg(r.id)).paymentStatus, undefined);
  assertPassAllowed(await db.doc(`registrations/${r.id}`).get());
});

test('a paid ticket cannot be booked until payments are set up', async () => {
  await db.doc('paymentSettings/ev').delete();
  await assert.rejects(book('a'), code('failed-precondition'));
  assert.equal(await sold(), 0);
});

test('nobody but the organizer side can confirm, and approving does not skip payment', async () => {
  const r = await book('a');
  await db.doc('eventStaff/ev_desk').set({ permissions: ['APPROVE_REGISTRATION'] });
  await db.doc('eventStaff/ev_lead').set({ permissions: ['FULL_ACCESS'] });
  for (const uid of ['a', 'stranger', 'desk']) await assert.rejects(review(uid, r.id, 'CONFIRM'), code('permission-denied'));
  for (const uid of ['org', 'desk']) {
    await assert.rejects(setRegistrationStatus(db, uid, { registrationId: r.id, status: 'APPROVED' }), code('failed-precondition'));
  }
  await assert.rejects(pay('b', r.id), code('permission-denied'));
  await review('lead', r.id, 'CONFIRM');
});

test('one payment cannot pay for two tickets', async () => {
  const a = await book('a');
  const b = await book('b');
  await assert.rejects(pay('a', a.id, '123'), code('invalid-argument'));
  await pay('a', a.id, '4123 4567 8901');
  await pay('a', a.id);
  await assert.rejects(pay('b', b.id), code('already-exists'));
  // Still refused after a refund and a new booking by the same person.
  await review('org', a.id, 'CONFIRM');
  await setRegistrationStatus(db, 'org', { registrationId: a.id, status: 'CANCELLED' });
  await review('org', a.id, 'REFUNDED');
  const again = await book('a');
  await assert.rejects(pay('a', again.id), code('already-exists'));
});

test('payment not found: the attendee can correct the number, and nobody is blocked by the typo', async () => {
  const a = await book('a');
  const b = await book('b');
  await pay('a', a.id);
  await review('org', a.id, 'NOT_RECEIVED');
  const back = await reg(a.id);
  assert.deepEqual([back.paymentStatus, back.status, back.paymentReference], ['DUE', 'PENDING', undefined]);
  assert.match(back.paymentNote, /412345678901/);
  await pay('b', b.id);
  await pay('a', a.id, '412345678902');
  assert.equal((await reg(a.id)).paymentNote, undefined);
});

test('unpaid seats are released, and can be booked or paid late if a seat is left', async () => {
  await seed({}, { capacity: 1 });
  const a = await book('a');
  assert.equal(await releaseUnpaidSeats(db), 0);
  assert.equal(await releaseUnpaidSeats(db, later()), 1);
  assert.equal(await releaseUnpaidSeats(db, later()), 0);
  const gone = await reg(a.id);
  assert.deepEqual([gone.status, gone.paymentStatus, gone.paymentDueAt, await sold()], ['CANCELLED', 'RELEASED', undefined, 0]);

  await pay('a', a.id);
  assert.deepEqual([(await reg(a.id)).status, await sold()], ['PENDING', 1]);

  await seed({}, { capacity: 1 });
  await db.recursiveDelete(db.collection('registrations'));
  await db.recursiveDelete(db.collection('paymentReferences'));
  const c = await book('c');
  await releaseUnpaidSeats(db, later());
  await book('d');
  await assert.rejects(pay('c', c.id), code('resource-exhausted'));
  await assert.rejects(review('org', c.id, 'CONFIRM'), code('resource-exhausted'));
  assert.equal(await sold(), 1);
  assert.equal((await db.doc(`paymentReferences/${UTR}`).get()).exists, false);
});

test('cancelling keeps track of the money', async () => {
  const a = await book('a');
  const cancel = (uid: string, status = 'CANCELLED') => setRegistrationStatus(db, uid, { registrationId: a.id, status });
  await pay('a', a.id);
  await assert.rejects(cancel('a'), code('failed-precondition'));
  await assert.rejects(cancel('org', 'REJECTED'), code('failed-precondition'));
  await review('org', a.id, 'CONFIRM');
  await assert.rejects(cancel('a'), code('failed-precondition'));
  await cancel('org');
  assert.deepEqual([(await reg(a.id)).paymentStatus, await sold()], ['REFUND_DUE', 0]);
  await assert.rejects(book('a'), code('failed-precondition'));
  await assert.rejects(review('org', a.id, 'CONFIRM'), code('failed-precondition'));
  await review('org', a.id, 'REFUNDED');
  assert.equal((await book('a')).status, 'PENDING');
});

test('an attendee can cancel before paying', async () => {
  const a = await book('a');
  await setRegistrationStatus(db, 'a', { registrationId: a.id, status: 'CANCELLED' });
  assert.deepEqual([(await reg(a.id)).paymentStatus, await sold()], ['RELEASED', 0]);
  assert.equal(await releaseUnpaidSeats(db, later()), 0);
});

test('someone promoted from the waitlist is asked to pay, not approved', async () => {
  await seed({ waitlistEnabled: true }, { capacity: 1 });
  const a = await book('a');
  const b = await book('b');
  assert.deepEqual([b.status, (await reg(b.id)).paymentStatus], ['WAITLISTED', undefined]);
  await assert.rejects(pay('b', b.id), code('failed-precondition'));
  await assert.rejects(review('org', b.id, 'CONFIRM'), code('failed-precondition'));
  await setRegistrationStatus(db, 'a', { registrationId: a.id, status: 'CANCELLED' });
  assert.equal((await promoteWaitlisted(db, 'org', { eventId: 'ev' })).promoted?.paymentDue, true);
  const promoted = await reg(b.id);
  assert.deepEqual([promoted.status, promoted.paymentStatus, promoted.payeeUpiId], ['PENDING', 'DUE', 'club@okaxis']);
  await pay('b', b.id);
});
