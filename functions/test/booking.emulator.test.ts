// Runs against the Firestore emulator: npm run test:booking (from the repo root).
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { bookSeat, registerForEvent, setRegistrationStatus, promoteWaitlisted } from '../src/booking.js';

if (!process.env.FIRESTORE_EMULATOR_HOST) throw new Error('Start this with "npm run test:booking".');
initializeApp({ projectId: 'easybook-rules-test' });
const db = getFirestore();

const form = (over = {}) => ({
  eventId: 'ev',
  ticketId: 't1',
  attendeeName: 'Asha',
  attendeeEmail: 'asha@x.test',
  attendeePhone: '999',
  ...over,
});
const book = (uid: string, over = {}) => registerForEvent(db, uid, form(over));
const code = (c: string) => (err: unknown) => (err as { code?: string }).code === c;
const ticket = async (id = 't1') => (await db.doc(`tickets/${id}`).get()).data()!;
const event = async () => (await db.doc('events/ev').get()).data()!;

async function seed(eventOver = {}, ticketOver = {}) {
  await db.doc('events/ev').set({
    id: 'ev', organizerId: 'org', publishedStatus: 'REGISTRATION_OPEN', approvalRequired: false,
    waitlistEnabled: false, capacity: 1000, registeredCount: 0, timezone: 'Asia/Kolkata (IST)',
    registrationDeadline: '2999-01-01T00:00', customFormFields: [], ...eventOver,
  });
  await db.doc('tickets/t1').set({ id: 't1', eventId: 'ev', name: 'General', price: 0, capacity: 5, soldCount: 0, active: true, ...ticketOver });
}

beforeEach(async () => {
  for (const c of ['events', 'tickets', 'registrations', 'users', 'eventStaff', 'paymentSettings']) await db.recursiveDelete(db.collection(c));
  await seed();
});

test('150 people registering at once for 100 seats: exactly 100 get in', async () => {
  await seed({}, { capacity: 100 });
  const results = await Promise.allSettled(Array.from({ length: 150 }, (_, i) => book(`u${i}`)));
  const failures = results.filter((r) => r.status === 'rejected') as PromiseRejectedResult[];
  assert.deepEqual([...new Set(failures.map((f) => f.reason.code))], ['resource-exhausted']);
  assert.equal(failures.length, 50);
  assert.equal((await ticket()).soldCount, 100);
  assert.equal((await event()).registeredCount, 100);
  const regs = (await db.collection('registrations').get()).docs;
  assert.equal(regs.length, 100);
  assert.equal(new Set(regs.map((r) => r.get('bookingId'))).size, 100);
});

test('no overselling even when bookings do not take turns (several servers)', async () => {
  await seed({}, { capacity: 3 });
  const results = await Promise.allSettled(Array.from({ length: 6 }, (_, i) => bookSeat(db, `u${i}`, form())));
  const booked = results.filter((r) => r.status === 'fulfilled').length;
  assert.ok(booked <= 3);
  assert.equal((await ticket()).soldCount, booked);
  assert.equal((await db.collection('registrations').get()).size, booked);
});

test('the event limit holds across several tickets', async () => {
  await seed({ capacity: 3 });
  await db.doc('tickets/t2').set({ id: 't2', eventId: 'ev', name: 'VIP', price: 0, capacity: 5, soldCount: 0, active: true });
  const results = await Promise.allSettled(Array.from({ length: 8 }, (_, i) => book(`u${i}`, { ticketId: i % 2 ? 't1' : 't2' })));
  assert.equal(results.filter((r) => r.status === 'fulfilled').length, 3);
});

test('double-clicking register books one seat', async () => {
  const results = await Promise.allSettled([book('a'), book('a'), book('a')]);
  assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
  assert.equal((await ticket()).soldCount, 1);
});

test('price, status and pass come from the server, not the caller', async () => {
  await seed({ approvalRequired: true }, { price: 500 });
  await db.doc('paymentSettings/ev').set({ upiId: 'club@okaxis', payeeName: 'Tech Club' });
  const reg = await book('a', { pricePaid: 0, status: 'APPROVED', qrPayload: 'EB2.x.y', userId: 'b' });
  assert.deepEqual([reg.pricePaid, reg.status, reg.qrPayload, reg.userId], [500, 'PENDING', '', 'a']);
});

test('refuses closed events, past deadlines, other events\' tickets and missing answers', async () => {
  await seed({ publishedStatus: 'PUBLISHED' });
  await assert.rejects(book('a'), code('failed-precondition'));
  await seed({ registrationDeadline: '2020-01-01T00:00' });
  await assert.rejects(book('a'), code('failed-precondition'));
  await seed({}, { eventId: 'other' });
  await assert.rejects(book('a'), code('not-found'));
  await seed({ customFormFields: [{ id: 'f', label: 'Roll no', type: 'text', required: true }] });
  await assert.rejects(book('a'), code('invalid-argument'));
  assert.deepEqual((await book('a', { customFieldsData: { f: '12', extra: 'x' } })).customFieldsData, { f: '12' });
});

test('cancelling frees the seat once, and the attendee can book again', async () => {
  await seed({}, { capacity: 1 });
  const reg = await book('a');
  await assert.rejects(setRegistrationStatus(db, 'b', { registrationId: reg.id, status: 'CANCELLED' }), code('permission-denied'));
  await assert.rejects(setRegistrationStatus(db, 'a', { registrationId: reg.id, status: 'APPROVED' }), code('permission-denied'));
  await setRegistrationStatus(db, 'a', { registrationId: reg.id, status: 'CANCELLED' });
  await setRegistrationStatus(db, 'a', { registrationId: reg.id, status: 'CANCELLED' });
  assert.equal((await ticket()).soldCount, 0);
  await book('a');
  assert.equal((await ticket()).soldCount, 1);
});

test('a checked-in attendee cannot cancel', async () => {
  const reg = await book('a');
  await db.doc(`registrations/${reg.id}`).update({ physicalStatus: 'CHECKED_IN' });
  await assert.rejects(setRegistrationStatus(db, 'a', { registrationId: reg.id, status: 'CANCELLED' }), code('failed-precondition'));
});

test('rejecting frees the seat; re-approving needs one', async () => {
  await seed({ approvalRequired: true }, { capacity: 1 });
  const a = await book('a');
  await setRegistrationStatus(db, 'org', { registrationId: a.id, status: 'REJECTED', reason: 'Full' });
  await book('b');
  await assert.rejects(setRegistrationStatus(db, 'org', { registrationId: a.id, status: 'APPROVED' }), code('resource-exhausted'));
  await assert.rejects(book('a'), code('already-exists'));
  assert.equal((await ticket()).soldCount, 1);
});

test('only the right staff can review', async () => {
  await seed({ approvalRequired: true });
  const a = await book('a');
  await db.doc('eventStaff/ev_door').set({ permissions: ['CHECK_IN'] });
  await db.doc('eventStaff/ev_desk').set({ permissions: ['APPROVE_REGISTRATION'] });
  const approve = (uid: string) => setRegistrationStatus(db, uid, { registrationId: a.id, status: 'APPROVED' });
  await assert.rejects(approve('door'), code('permission-denied'));
  await assert.rejects(approve('stranger'), code('permission-denied'));
  await approve('desk');
});

test('waitlist: first come first served, and newcomers cannot jump it', async () => {
  await seed({ waitlistEnabled: true }, { capacity: 1 });
  const a = await book('a');
  const b = await book('b');
  const c = await book('c');
  assert.deepEqual([b.status, b.waitlistNumber, c.waitlistNumber], ['WAITLISTED', 1, 2]);
  await assert.rejects(promoteWaitlisted(db, 'org', { eventId: 'ev' }), code('resource-exhausted'));
  await setRegistrationStatus(db, 'a', { registrationId: a.id, status: 'CANCELLED' });
  assert.equal((await book('d')).status, 'WAITLISTED');
  await assert.rejects(promoteWaitlisted(db, 'a', { eventId: 'ev' }), code('permission-denied'));
  assert.equal((await promoteWaitlisted(db, 'org', { eventId: 'ev' })).promoted?.registrationId, b.id);
  const t = await ticket();
  assert.deepEqual([t.soldCount, t.waitlistCount], [1, 2]);
});
