import { initializeApp } from 'firebase-admin/app';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import { onCall, HttpsError } from 'firebase-functions/v2/https';
import { defineSecret, defineString } from 'firebase-functions/params';
import { loadPrivateKey, signPassToken } from './passToken.js';

initializeApp();

/** Ed25519 private key used to sign passes. Set with: firebase functions:secrets:set QR_SIGNING_PRIVATE_KEY */
const qrSigningKey = defineSecret('QR_SIGNING_PRIVATE_KEY');

/** Named Firestore database the web app uses (firebase-applet-config.json → firestoreDatabaseId). */
const firestoreDatabaseId = defineString('FIRESTORE_DATABASE_ID', {
  default: 'ai-studio-add6152a-f2f0-4b4c-a12a-2bab3cb7830d',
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

  const db = getFirestore(firestoreDatabaseId.value());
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
