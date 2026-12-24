import { initializeApp } from 'firebase-admin/app';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import { onCall, CallableRequest, HttpsError } from 'firebase-functions/v2/https';
import { onSchedule } from 'firebase-functions/v2/scheduler';
import { defineSecret, defineString } from 'firebase-functions/params';
import { loadPrivateKey, signPassToken } from './passToken.js';
import * as booking from './booking.js';
import * as payments from './payments.js';

initializeApp();

/** Ed25519 private key used to sign passes. Set with: firebase functions:secrets:set QR_SIGNING_PRIVATE_KEY */
const qrSigningKey = defineSecret('QR_SIGNING_PRIVATE_KEY');

/** Named Firestore database the web app uses (firebase-applet-config.json → firestoreDatabaseId). */
const firestoreDatabaseId = defineString('FIRESTORE_DATABASE_ID', {
  default: 'ai-studio-add6152a-f2f0-4b4c-a12a-2bab3cb7830d',
});

const database = () => getFirestore(firestoreDatabaseId.value());

function requireUid(request: CallableRequest): string {
  if (!request.auth?.uid) throw new HttpsError('unauthenticated', 'Sign in first.');
  return request.auth.uid;
}

/**
 * Books a seat (or a waitlist place) for the caller. Enforces ticket and event
 * capacity. One instance, so that simultaneous bookings take turns in memory
 * (see takeTurns) instead of fighting over the same documents.
 */
export const registerForEvent = onCall({ maxInstances: 1, concurrency: 250 }, (request) =>
  booking.registerForEvent(database(), requireUid(request), request.data ?? {})
);

/** Approve, reject or cancel a registration, releasing or taking its seat. */
export const setRegistrationStatus = onCall((request) =>
  booking.setRegistrationStatus(database(), requireUid(request), request.data ?? {})
);

/** Gives a free seat to the next person on the waitlist. */
export const promoteWaitlisted = onCall((request) =>
  booking.promoteWaitlisted(database(), requireUid(request), request.data ?? {})
);

/** The attendee reports the UPI reference number of their payment. */
export const submitPayment = onCall((request) =>
  payments.submitPayment(database(), requireUid(request), request.data ?? {})
);

/** The organizer confirms a payment, reports it missing, or records a refund. */
export const reviewPayment = onCall((request) =>
  payments.reviewPayment(database(), requireUid(request), request.data ?? {})
);

/** Frees seats that were held but never paid for. */
export const releaseUnpaidSeats = onSchedule('every 5 minutes', async () => {
  await payments.releaseUnpaidSeats(database());
});

/**
 * Issues a server-signed QR pass for a registration.
 *
 * The client sends only a registration id. Every claim inside the token is
 * read from Firestore here, so a caller cannot get a signature over ids they
 * made up. The caller must be the registrant, the event's organizer, or an admin.
 */
export const issuePassToken = onCall({ secrets: [qrSigningKey] }, async (request) => {
  const uid = request.auth?.uid;
  if (!uid) {
    throw new HttpsError('unauthenticated', 'Sign in to get your event pass.');
  }

  const registrationId = request.data?.registrationId;
  if (typeof registrationId !== 'string' || !registrationId || registrationId.length > 200) {
    throw new HttpsError('invalid-argument', 'registrationId is required.');
  }

  const db = database();
  const regRef = db.collection('registrations').doc(registrationId);
  const regSnap = await regRef.get();
  if (!regSnap.exists) {
    throw new HttpsError('not-found', 'Registration not found.');
  }
  const reg = regSnap.data() as { id?: string; eventId?: string; bookingId?: string; userId?: string };
  if (!reg.eventId || !reg.bookingId) {
    throw new HttpsError('failed-precondition', 'Registration is missing its event or booking id.');
  }

  if (reg.userId !== uid) {
    const [eventSnap, userSnap] = await Promise.all([
      db.collection('events').doc(reg.eventId).get(),
      db.collection('users').doc(uid).get(),
    ]);
    const isOrganizer = eventSnap.exists && eventSnap.get('organizerId') === uid;
    const isAdmin = userSnap.exists && userSnap.get('role') === 'ADMIN';
    if (!isOrganizer && !isAdmin) {
      throw new HttpsError('permission-denied', 'You can only get passes for your own registrations.');
    }
  }

  booking.assertPassAllowed(regSnap);

  const token = signPassToken(
    {
      v: 2,
      e: reg.eventId,
      b: reg.bookingId,
      r: regSnap.id,
      iat: Math.floor(Date.now() / 1000),
    },
    loadPrivateKey(qrSigningKey.value())
  );

  await regRef.update({ qrPayload: token, qrIssuedAt: FieldValue.serverTimestamp() });
  return { token };
});
