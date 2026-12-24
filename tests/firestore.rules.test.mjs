// Firestore security rules tests. Run with: npm run test:rules
// (starts the Firestore emulator via firebase-tools; needs Java).
import { test, before, after, beforeEach, describe } from 'node:test';
import { readFileSync } from 'node:fs';
import {
  initializeTestEnvironment,
  assertSucceeds,
  assertFails,
} from '@firebase/rules-unit-testing';
import { doc, getDoc, setDoc, updateDoc, deleteDoc, collection, getDocs, query, where } from 'firebase/firestore';

let env;

const users = {
  admin: { id: 'admin', email: 'admin@x.test', name: 'Admin', role: 'ADMIN' },
  org: { id: 'org', email: 'org@x.test', name: 'Organizer', role: 'ORGANIZER' },
  org2: { id: 'org2', email: 'org2@x.test', name: 'Other Organizer', role: 'ORGANIZER' },
  alice: { id: 'alice', email: 'alice@x.test', name: 'Alice', role: 'ATTENDEE' },
  bob: { id: 'bob', email: 'bob@x.test', name: 'Bob', role: 'ATTENDEE' },
  regStaff: { id: 'regStaff', email: 'rs@x.test', name: 'Reg Staff', role: 'VOLUNTEER' },
  checkStaff: { id: 'checkStaff', email: 'cs@x.test', name: 'Check Staff', role: 'VOLUNTEER' },
  manager: { id: 'manager', email: 'm@x.test', name: 'Manager', role: 'VOLUNTEER' },
};

const as = (name) => env.authenticatedContext(name, { email: users[name].email }).firestore();
const anon = () => env.unauthenticatedContext().firestore();

const baseReg = (over = {}) => ({
  id: 'reg_alice',
  bookingId: 'BK-1',
  eventId: 'ev_open',
  ticketId: 't1',
  userId: 'alice',
  attendeeName: 'Alice',
  attendeeEmail: 'alice@x.test',
  status: 'PENDING',
  physicalStatus: 'NOT_CHECKED_IN',
  certificateEligible: false,
  certificateIssued: false,
  createdAt: 'now',
  updatedAt: 'now',
  ...over,
});

before(async () => {
  env = await initializeTestEnvironment({
    projectId: 'easybook-rules-test',
    firestore: { rules: readFileSync(new URL('../firestore.rules', import.meta.url), 'utf8') },
  });
});

after(async () => {
  await env?.cleanup();
});

beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    for (const u of Object.values(users)) await setDoc(doc(db, 'users', u.id), u);
    await setDoc(doc(db, 'events', 'ev_open'), {
      id: 'ev_open', organizerId: 'org', publishedStatus: 'REGISTRATION_OPEN', approvalRequired: true,
    });
    await setDoc(doc(db, 'events', 'ev_auto'), {
      id: 'ev_auto', organizerId: 'org', publishedStatus: 'REGISTRATION_OPEN', approvalRequired: false,
    });
    await setDoc(doc(db, 'events', 'ev_draft'), {
      id: 'ev_draft', organizerId: 'org', publishedStatus: 'DRAFT', approvalRequired: false,
    });
    await setDoc(doc(db, 'events', 'ev_other'), {
      id: 'ev_other', organizerId: 'org2', publishedStatus: 'REGISTRATION_OPEN', approvalRequired: false,
    });
    await setDoc(doc(db, 'eventStaff', 'ev_open_regStaff'), {
      eventId: 'ev_open', userId: 'regStaff', role: 'REGISTRATION_STAFF',
      permissions: ['VIEW_REGISTRATIONS', 'APPROVE_REGISTRATION', 'REJECT_REGISTRATION'],
    });
    await setDoc(doc(db, 'eventStaff', 'ev_open_checkStaff'), {
      eventId: 'ev_open', userId: 'checkStaff', role: 'CHECK_IN_STAFF',
      permissions: ['QR_SCAN', 'CHECK_IN', 'CHECK_OUT', 'RE_ENTRY', 'VIEW_ATTENDEES'],
    });
    await setDoc(doc(db, 'eventStaff', 'ev_open_manager'), {
      eventId: 'ev_open', userId: 'manager', role: 'EVENT_MANAGER',
      permissions: ['EVENT_SETTINGS', 'MANAGE_STAFF', 'MANAGE_TICKETS'],
    });
    await setDoc(doc(db, 'registrations', 'reg_alice'), baseReg());
    await setDoc(doc(db, 'teams', 'team_alice'), {
      eventId: 'ev_open', leaderId: 'alice', memberIds: ['alice', 'bob'], name: 'A-Team',
    });
  });
});

describe('users', () => {
  test('user reads own profile', async () => {
    await assertSucceeds(getDoc(doc(as('alice'), 'users', 'alice')));
  });
  test('user cannot read another profile', async () => {
    await assertFails(getDoc(doc(as('alice'), 'users', 'bob')));
    await assertFails(getDoc(doc(as('org'), 'users', 'alice')));
  });
  test('anonymous cannot read profiles', async () => {
    await assertFails(getDoc(doc(anon(), 'users', 'alice')));
  });
  test('user cannot list all profiles', async () => {
    await assertFails(getDocs(collection(as('alice'), 'users')));
  });
  test('admin reads any profile and lists all', async () => {
    await assertSucceeds(getDoc(doc(as('admin'), 'users', 'alice')));
    await assertSucceeds(getDocs(collection(as('admin'), 'users')));
  });
  test('new user creates own ATTENDEE profile', async () => {
    const db = env.authenticatedContext('carol', { email: 'carol@x.test' }).firestore();
    await assertSucceeds(setDoc(doc(db, 'users', 'carol'), {
      id: 'carol', email: 'carol@x.test', name: 'Carol', role: 'ATTENDEE', createdAt: 'now',
    }));
  });
  test('new user cannot self-assign a privileged role or organization', async () => {
    const db = env.authenticatedContext('carol', { email: 'carol@x.test' }).firestore();
    for (const role of ['ORGANIZER', 'ADMIN', 'VOLUNTEER']) {
      await assertFails(setDoc(doc(db, 'users', 'carol'), {
        id: 'carol', email: 'carol@x.test', name: 'Carol', role, createdAt: 'now',
      }));
    }
    await assertFails(setDoc(doc(db, 'users', 'carol'), {
      id: 'carol', email: 'carol@x.test', name: 'Carol', role: 'ATTENDEE', organizationId: 'o1', createdAt: 'now',
    }));
  });
  test('user cannot create a profile for someone else', async () => {
    const db = env.authenticatedContext('carol', { email: 'carol@x.test' }).firestore();
    await assertFails(setDoc(doc(db, 'users', 'dave'), {
      id: 'dave', email: 'carol@x.test', name: 'Dave', role: 'ATTENDEE',
    }));
  });
  test('user edits own name/phone but not role, email or organization', async () => {
    const db = as('alice');
    await assertSucceeds(updateDoc(doc(db, 'users', 'alice'), { name: 'Alice B', phone: '123' }));
    await assertFails(updateDoc(doc(db, 'users', 'alice'), { role: 'ADMIN' }));
    await assertFails(updateDoc(doc(db, 'users', 'alice'), { organizationId: 'o1' }));
    await assertFails(updateDoc(doc(db, 'users', 'alice'), { email: 'evil@x.test' }));
  });
  test('user cannot edit someone else', async () => {
    await assertFails(updateDoc(doc(as('alice'), 'users', 'bob'), { name: 'Hacked' }));
  });
  test('admin promotes a user', async () => {
    await assertSucceeds(updateDoc(doc(as('admin'), 'users', 'alice'), { role: 'ORGANIZER', organizationId: 'o1' }));
  });
  test('only admin deletes profiles', async () => {
    await assertFails(deleteDoc(doc(as('alice'), 'users', 'alice')));
    await assertSucceeds(deleteDoc(doc(as('admin'), 'users', 'alice')));
  });
});

describe('events', () => {
  test('published events are public; drafts are not', async () => {
    await assertSucceeds(getDoc(doc(anon(), 'events', 'ev_open')));
    await assertFails(getDoc(doc(anon(), 'events', 'ev_draft')));
    await assertFails(getDoc(doc(as('alice'), 'events', 'ev_draft')));
    await assertSucceeds(getDoc(doc(as('org'), 'events', 'ev_draft')));
  });
  test('only organizers create events, as themselves', async () => {
    await assertFails(setDoc(doc(as('alice'), 'events', 'e1'), { id: 'e1', organizerId: 'alice', publishedStatus: 'DRAFT' }));
    await assertFails(setDoc(doc(as('org'), 'events', 'e1'), { id: 'e1', organizerId: 'org2', publishedStatus: 'DRAFT' }));
    await assertSucceeds(setDoc(doc(as('org'), 'events', 'e1'), { id: 'e1', organizerId: 'org', publishedStatus: 'DRAFT' }));
  });
  test('other organizers and attendees cannot edit an event', async () => {
    await assertFails(updateDoc(doc(as('org2'), 'events', 'ev_open'), { name: 'x' }));
    await assertFails(updateDoc(doc(as('alice'), 'events', 'ev_open'), { name: 'x' }));
    await assertFails(updateDoc(doc(as('regStaff'), 'events', 'ev_open'), { name: 'x' }));
  });
  test('owner and event manager can edit; ownership cannot move', async () => {
    await assertSucceeds(updateDoc(doc(as('org'), 'events', 'ev_open'), { name: 'x' }));
    await assertSucceeds(updateDoc(doc(as('manager'), 'events', 'ev_open'), { name: 'y' }));
    await assertFails(updateDoc(doc(as('manager'), 'events', 'ev_open'), { organizerId: 'manager' }));
  });
});

describe('event lists the app runs', () => {
  const open = ['PUBLISHED', 'REGISTRATION_OPEN', 'REGISTRATION_CLOSED', 'ONGOING', 'COMPLETED', 'CANCELLED'];
  test('anyone lists public events, but not every event', async () => {
    await assertSucceeds(getDocs(query(collection(anon(), 'events'), where('publishedStatus', 'in', open))));
    await assertFails(getDocs(collection(as('alice'), 'events')));
  });
  test('organizer lists own events including drafts; admin lists all', async () => {
    await assertSucceeds(getDocs(query(collection(as('org'), 'events'), where('organizerId', '==', 'org'))));
    await assertFails(getDocs(query(collection(as('org2'), 'events'), where('organizerId', '==', 'org'))));
    await assertSucceeds(getDocs(collection(as('admin'), 'events')));
  });
});

describe('seat counters', () => {
  test('organizers cannot write the counters the booking functions keep', async () => {
    await env.withSecurityRulesDisabled((ctx) =>
      setDoc(doc(ctx.firestore(), 'tickets', 't1'), { eventId: 'ev_open', capacity: 5, soldCount: 5 }));
    await assertFails(updateDoc(doc(as('org'), 'tickets', 't1'), { soldCount: 0 }));
    await assertFails(updateDoc(doc(as('org'), 'tickets', 't1'), { waitlistCount: 0 }));
    await assertFails(updateDoc(doc(as('org'), 'events', 'ev_open'), { registeredCount: 0 }));
    await assertFails(setDoc(doc(as('org'), 'tickets', 't2'), { eventId: 'ev_open', capacity: 5, soldCount: -5 }));
    await assertSucceeds(updateDoc(doc(as('org'), 'tickets', 't1'), { capacity: 10 }));
  });
});

describe('registrations', () => {
  test('nobody creates or deletes a registration directly; the booking function does', async () => {
    for (const who of ['bob', 'org', 'admin']) {
      await assertFails(setDoc(doc(as(who), 'registrations', 'reg_new'),
        baseReg({ id: 'reg_new', userId: who, eventId: 'ev_auto', status: 'PENDING' })));
    }
    await assertFails(deleteDoc(doc(as('org'), 'registrations', 'reg_alice')));
  });
  test('nobody changes a registration status directly', async () => {
    for (const [who, status] of [['alice', 'CANCELLED'], ['alice', 'APPROVED'], ['regStaff', 'APPROVED'], ['org', 'APPROVED'], ['admin', 'REJECTED']]) {
      await assertFails(updateDoc(doc(as(who), 'registrations', 'reg_alice'), { status, updatedAt: 'later' }));
    }
  });
  test('attendee reads own registration; others cannot', async () => {
    await assertSucceeds(getDoc(doc(as('alice'), 'registrations', 'reg_alice')));
    await assertFails(getDoc(doc(as('bob'), 'registrations', 'reg_alice')));
    await assertFails(getDoc(doc(anon(), 'registrations', 'reg_alice')));
    await assertFails(getDoc(doc(as('org2'), 'registrations', 'reg_alice')));
  });
  test('attendee lists only own registrations', async () => {
    await assertSucceeds(getDocs(query(collection(as('alice'), 'registrations'), where('userId', '==', 'alice'))));
    await assertFails(getDocs(collection(as('alice'), 'registrations')));
  });
  test('organizer and assigned staff read event registrations', async () => {
    await assertSucceeds(getDoc(doc(as('org'), 'registrations', 'reg_alice')));
    await assertSucceeds(getDoc(doc(as('regStaff'), 'registrations', 'reg_alice')));
    await assertSucceeds(getDoc(doc(as('checkStaff'), 'registrations', 'reg_alice')));
  });
  test('attendee and registration staff cannot check anyone in', async () => {
    await assertFails(updateDoc(doc(as('alice'), 'registrations', 'reg_alice'), { physicalStatus: 'CHECKED_IN' }));
    await assertFails(updateDoc(doc(as('regStaff'), 'registrations', 'reg_alice'), { physicalStatus: 'CHECKED_IN' }));
  });
  test('check-in staff check in but cannot approve', async () => {
    await assertSucceeds(updateDoc(doc(as('checkStaff'), 'registrations', 'reg_alice'), { physicalStatus: 'CHECKED_IN', checkedInAt: 'now' }));
    await assertFails(updateDoc(doc(as('checkStaff'), 'registrations', 'reg_alice'), { status: 'APPROVED' }));
  });
  test('event manager marks certificate fields but not status', async () => {
    await assertSucceeds(updateDoc(doc(as('manager'), 'registrations', 'reg_alice'), { certificateEligible: true, certificateIssued: true, certificateId: 'c1', updatedAt: 'later' }));
    await assertFails(updateDoc(doc(as('manager'), 'registrations', 'reg_alice'), { status: 'APPROVED' }));
    await assertFails(updateDoc(doc(as('checkStaff'), 'registrations', 'reg_alice'), { certificateId: 'forged' }));
  });
  test('nobody marks a payment from the browser', async () => {
    for (const who of ['alice', 'org', 'admin', 'regStaff']) {
      for (const change of [{ paymentStatus: 'PAID' }, { pricePaid: 0 }, { payeeUpiId: 'thief@upi' }]) {
        await assertFails(updateDoc(doc(as(who), 'registrations', 'reg_alice'), change));
      }
    }
  });
  test('only the event owner decides where ticket money goes', async () => {
    const settings = { upiId: 'club@okaxis', payeeName: 'Tech Club', updatedAt: 'now' };
    for (const who of ['alice', 'org2', 'manager', 'regStaff']) {
      await assertFails(setDoc(doc(as(who), 'paymentSettings', 'ev_open'), settings));
      await assertFails(getDoc(doc(as(who), 'paymentSettings', 'ev_open')));
    }
    await assertFails(setDoc(doc(as('org'), 'paymentSettings', 'ev_open'), { ...settings, upiId: 'not a upi id' }));
    await assertSucceeds(setDoc(doc(as('org'), 'paymentSettings', 'ev_open'), settings));
    await assertSucceeds(getDoc(doc(as('org'), 'paymentSettings', 'ev_open')));
  });
  test('organizer of a different event cannot touch it', async () => {
    await assertFails(updateDoc(doc(as('org2'), 'registrations', 'reg_alice'), { status: 'REJECTED' }));
  });
  test('event organizer can update anything but identity links and the seat', async () => {
    await assertSucceeds(updateDoc(doc(as('org'), 'registrations', 'reg_alice'), { certificateEligible: true }));
    await assertFails(updateDoc(doc(as('org'), 'registrations', 'reg_alice'), { userId: 'bob' }));
    await assertFails(updateDoc(doc(as('org'), 'registrations', 'reg_alice'), { qrPayload: 'EB2.other.sig' }));
    await assertFails(updateDoc(doc(as('org'), 'registrations', 'reg_alice'), { ticketId: 't2' }));
  });
});

describe('teams', () => {
  test('leader creates a team for an open event', async () => {
    await assertSucceeds(setDoc(doc(as('bob'), 'teams', 't_bob'), { eventId: 'ev_open', leaderId: 'bob', memberIds: ['bob'], name: 'B' }));
    await assertFails(setDoc(doc(as('bob'), 'teams', 't_fake'), { eventId: 'ev_open', leaderId: 'alice', memberIds: ['bob'], name: 'B' }));
    await assertFails(setDoc(doc(anon(), 'teams', 't_anon'), { eventId: 'ev_open', leaderId: 'x', name: 'B' }));
  });
  test('members read, outsiders cannot', async () => {
    await assertSucceeds(getDoc(doc(as('bob'), 'teams', 'team_alice')));
    await assertSucceeds(getDoc(doc(as('org'), 'teams', 'team_alice')));
    await assertFails(getDoc(doc(as('org2'), 'teams', 'team_alice')));
    await assertFails(getDoc(doc(anon(), 'teams', 'team_alice')));
  });
  test('only leader or organizer edits; leader cannot hand off leadership', async () => {
    await assertSucceeds(updateDoc(doc(as('alice'), 'teams', 'team_alice'), { name: 'Renamed' }));
    await assertFails(updateDoc(doc(as('alice'), 'teams', 'team_alice'), { leaderId: 'bob' }));
    await assertFails(updateDoc(doc(as('bob'), 'teams', 'team_alice'), { name: 'Bob took over' }));
    await assertSucceeds(updateDoc(doc(as('org'), 'teams', 'team_alice'), { name: 'Org edit' }));
  });
  test('only organizer deletes teams', async () => {
    await assertFails(deleteDoc(doc(as('alice'), 'teams', 'team_alice')));
    await assertSucceeds(deleteDoc(doc(as('org'), 'teams', 'team_alice')));
  });
});

describe('eventStaff', () => {
  test('attendee cannot make themselves staff', async () => {
    await assertFails(setDoc(doc(as('alice'), 'eventStaff', 'ev_open_alice'), {
      eventId: 'ev_open', userId: 'alice', role: 'CHECK_IN_STAFF', permissions: ['CHECK_IN'],
    }));
  });
  test('owner assigns staff with id {eventId}_{userId}', async () => {
    await assertSucceeds(setDoc(doc(as('org'), 'eventStaff', 'ev_open_bob'), {
      eventId: 'ev_open', userId: 'bob', role: 'CHECK_IN_STAFF', permissions: ['CHECK_IN'],
    }));
    await assertFails(setDoc(doc(as('org'), 'eventStaff', 'random'), {
      eventId: 'ev_open', userId: 'bob', role: 'CHECK_IN_STAFF', permissions: ['CHECK_IN'],
    }));
  });
  test('event manager cannot grant organizer access or edit own grant', async () => {
    await assertSucceeds(setDoc(doc(as('manager'), 'eventStaff', 'ev_open_bob'), {
      eventId: 'ev_open', userId: 'bob', role: 'CHECK_IN_STAFF', permissions: ['CHECK_IN'],
    }));
    await assertFails(setDoc(doc(as('manager'), 'eventStaff', 'ev_open_bob'), {
      eventId: 'ev_open', userId: 'bob', role: 'ORGANIZER', permissions: ['FULL_ACCESS'],
    }));
    await assertFails(updateDoc(doc(as('manager'), 'eventStaff', 'ev_open_manager'), {
      permissions: ['EVENT_SETTINGS', 'MANAGE_STAFF', 'FULL_ACCESS'],
    }));
  });
  test('check-in staff can load everything the check-in page reads', async () => {
    const db = as('checkStaff');
    await assertSucceeds(getDocs(query(collection(db, 'eventStaff'), where('userId', '==', 'checkStaff'))));
    for (const name of ['registrations', 'attendanceBlocks', 'attendanceRecords']) {
      await assertSucceeds(getDocs(query(collection(db, name), where('eventId', '==', 'ev_open'))));
      if (name !== 'attendanceBlocks') {
        await assertFails(getDocs(query(collection(db, name), where('eventId', '==', 'ev_other'))));
      }
    }
    await assertFails(getDocs(query(collection(db, 'eventStaff'), where('userId', '==', 'regStaff'))));
  });
  test('organizer and check-in staff can look for a record before the first scan', async () => {
    for (const name of ['org', 'checkStaff']) {
      const missing = await assertSucceeds(getDoc(doc(as(name), 'attendanceRecords', 'block1__reg_alice')));
      if (missing.exists()) throw new Error('expected no record');
    }
    await assertFails(getDoc(doc(anon(), 'attendanceRecords', 'block1__reg_alice')));
    await env.withSecurityRulesDisabled((ctx) =>
      setDoc(doc(ctx.firestore(), 'attendanceRecords', 'block1__reg_alice'), { eventId: 'ev_open', attendeeId: 'alice' })
    );
    await assertFails(getDoc(doc(as('bob'), 'attendanceRecords', 'block1__reg_alice')));
  });
  test('staff of one event get nothing on another', async () => {
    await assertFails(updateDoc(doc(as('manager'), 'events', 'ev_other'), { name: 'x' }));
  });
});

describe('other collections', () => {
  test('certificates verifiable publicly, issued only by organizers', async () => {
    await env.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), 'certificates', 'c1'), { eventId: 'ev_open', registrationId: 'reg_alice', certificateNumber: 'N1', status: 'VALID' });
    });
    await assertSucceeds(getDoc(doc(anon(), 'certificates', 'c1')));
    await assertFails(setDoc(doc(as('alice'), 'certificates', 'c2'), { eventId: 'ev_open', registrationId: 'reg_alice' }));
    await assertFails(updateDoc(doc(as('alice'), 'certificates', 'c1'), { status: 'VALID' }));
    await assertSucceeds(setDoc(doc(as('org'), 'certificates', 'c2'), { eventId: 'ev_open', registrationId: 'reg_alice' }));
  });
  test('certificates are public, so an attendee email is refused', async () => {
    const cert = { eventId: 'ev_open', registrationId: 'reg_alice' };
    await assertFails(setDoc(doc(as('org'), 'certificates', 'c3'), { ...cert, participantEmail: 'alice@x.test' }));
    await assertSucceeds(setDoc(doc(as('org'), 'certificates', 'c3'), cert));
    await assertFails(updateDoc(doc(as('org'), 'certificates', 'c3'), { participantEmail: 'alice@x.test' }));
    await assertSucceeds(updateDoc(doc(as('org'), 'certificates', 'c3'), { status: 'REVOKED' }));
  });
  test('audit logs are append-only', async () => {
    const ref = doc(as('checkStaff'), 'attendanceAuditLogs', 'l1');
    await assertSucceeds(setDoc(ref, { eventId: 'ev_open', actorId: 'checkStaff', actionType: 'CHECK_IN' }));
    await assertFails(updateDoc(doc(as('org'), 'attendanceAuditLogs', 'l1'), { actionType: 'X' }));
    await assertFails(deleteDoc(doc(as('org'), 'attendanceAuditLogs', 'l1')));
    await assertFails(setDoc(doc(as('alice'), 'attendanceAuditLogs', 'l2'), { eventId: 'ev_open', actorId: 'alice' }));
  });
  test('tickets editable only by event managers', async () => {
    await assertFails(setDoc(doc(as('alice'), 'tickets', 't9'), { eventId: 'ev_open', price: 0 }));
    await assertSucceeds(setDoc(doc(as('org'), 'tickets', 't9'), { eventId: 'ev_open', price: 0 }));
  });
});
