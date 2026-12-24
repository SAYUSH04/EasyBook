import { collection, doc, getDoc, getDocs, query, setDoc, updateDoc, where } from 'firebase/firestore';
import { db } from '../config/firebase';
import {
  CertificateRecord,
  EventItem,
  Registration,
  AttendanceBlock,
  AttendanceRecord,
} from '../types';
import { fetchBlocksForEvent, fetchRecordsForEvent, recordAuditLog } from './attendanceService';
import { updateRegistrationFields } from './bookingService';
import { clean, fetchWhere } from './firestoreUtils';

const CERT_COLLECTION = 'certificates';
// Unambiguous characters only (no 0/O, 1/I/L) so numbers can be read aloud or typed.
const CERT_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

function generateCertificateNumber(): string {
  const bytes = new Uint8Array(10);
  crypto.getRandomValues(bytes);
  const suffix = Array.from(bytes, (b) => CERT_ALPHABET[b % CERT_ALPHABET.length]).join('');
  return `EASYBOOK-CERT-${new Date().getFullYear()}-${suffix}`;
}

/** Finds a certificate by document id or certificate number. */
async function findCertificate(identifier: string): Promise<CertificateRecord | null> {
  const trimmed = identifier.trim();
  if (!trimmed) return null;

  // Accept a pasted verification URL: take its last path segment.
  const lastSegment = trimmed.split(/[/?#]/).filter(Boolean).pop() || trimmed;

  const byId = await getDoc(doc(db, CERT_COLLECTION, lastSegment));
  if (byId.exists()) return byId.data() as CertificateRecord;

  const byNumber = await getDocs(
    query(collection(db, CERT_COLLECTION), where('certificateNumber', '==', lastSegment.toUpperCase()))
  );
  return byNumber.empty ? null : (byNumber.docs[0].data() as CertificateRecord);
}

export interface EligibilityResult {
  isEligible: boolean;
  attendedCount: number;
  totalSessions: number;
  percentage: number;
  reason: string;
}

/**
 * Calculates real rule-based eligibility from attendance records
 */
export async function calculateEligibility(
  event: EventItem,
  registration: Registration,
  blocks?: AttendanceBlock[],
  records?: AttendanceRecord[]
): Promise<EligibilityResult> {
  const allBlocks = blocks || (await fetchBlocksForEvent(event.id));
  const allRecords = records || (await fetchRecordsForEvent(event.id));

  const totalSessions = allBlocks.length;
  if (totalSessions === 0) {
    return {
      isEligible: false,
      attendedCount: 0,
      totalSessions: 0,
      percentage: 0,
      reason: 'No attendance blocks defined for this event.',
    };
  }

  // Count sessions where attendee has a PRESENT record
  const attendedSessionIds = new Set(
    allRecords
      .filter((r) => r.registrationId === registration.id && r.status === 'PRESENT')
      .map((r) => r.attendanceBlockId)
  );

  const attendedCount = attendedSessionIds.size;
  const percentage = Math.round((attendedCount / totalSessions) * 100);

  const criteria = event.certificateSettings?.criteria || { rule: 'PERCENTAGE', minPercentage: 75 };

  let isEligible = false;
  let reason = '';

  switch (criteria.rule) {
    case 'PERCENTAGE': {
      const required = criteria.minPercentage ?? 75;
      isEligible = percentage >= required;
      reason = isEligible
        ? `Attendance (${percentage}%) meets or exceeds ${required}% threshold.`
        : `Attendance (${percentage}%) is below required ${required}% minimum threshold.`;
      break;
    }
    case 'MIN_SESSIONS': {
      const minReq = criteria.minSessions ?? Math.ceil(totalSessions * 0.7);
      isEligible = attendedCount >= minReq;
      reason = isEligible
        ? `Attended ${attendedCount} of ${totalSessions} sessions (Requirement: minimum ${minReq} sessions).`
        : `Attended ${attendedCount} sessions; requires at least ${minReq} sessions for certificate issuance.`;
      break;
    }
    case 'MANDATORY_BLOCKS': {
      const mandatory = criteria.mandatoryBlockIds || [];
      const missing = mandatory.filter((id) => !attendedSessionIds.has(id));
      isEligible = missing.length === 0;
      reason = isEligible
        ? 'Successfully completed all required mandatory sessions.'
        : `Missing ${missing.length} mandatory session block(s).`;
      break;
    }
    case 'ORGANIZER_APPROVAL':
    default: {
      isEligible = registration.certificateEligible ?? false;
      reason = isEligible
        ? 'Manual organizer approval granted.'
        : 'Pending organizer review and certificate approval.';
      break;
    }
  }

  return {
    isEligible,
    attendedCount,
    totalSessions,
    percentage,
    reason,
  };
}

export async function issueCertificate(
  event: EventItem,
  registration: Registration,
  actor: { id: string; name: string; role: string }
): Promise<CertificateRecord> {
  // Return the existing certificate if one is already valid for this registration.
  const forEvent = await fetchWhere<CertificateRecord>(CERT_COLLECTION, 'eventId', event.id);
  const existing = forEvent.find((c) => c.registrationId === registration.id && c.status === 'VALID');
  if (existing) {
    return existing;
  }

  const eligibility = await calculateEligibility(event, registration);
  const now = new Date().toISOString();
  const ref = doc(collection(db, CERT_COLLECTION));
  const certNumber = generateCertificateNumber();

  // Certificates are publicly readable, so contact details stay on the registration.
  const newCert: CertificateRecord = {
    id: ref.id,
    certificateNumber: certNumber,
    eventId: event.id,
    eventName: event.name,
    registrationId: registration.id,
    participantName: registration.attendeeName,
    certificateType: event.certificateSettings?.type || 'COMPLETION',
    status: 'VALID',
    issueDate: now,
    issuerName: event.certificateSettings?.issuerName || 'Event Convener',
    issuerDesignation: event.certificateSettings?.issuerDesignation || 'Operations Lead, EasyBook',
    organizationName: event.organizationName || 'EasyBook Verified Hub',
    qrVerificationUrl: `${window.location.origin}/verify/${ref.id}`,
    sessionsAttendedCount: eligibility.attendedCount,
    totalSessionsCount: eligibility.totalSessions,
    attendancePercentage: eligibility.percentage,
    createdAt: now,
  };

  await setDoc(ref, clean(newCert));

  await updateRegistrationFields(registration.id, {
    certificateEligible: true,
    certificateIssued: true,
    certificateId: ref.id,
    updatedAt: now,
  });

  await recordAuditLog({
    eventId: event.id,
    attendeeId: registration.id,
    attendeeName: registration.attendeeName,
    actionType: 'CERTIFICATE_GENERATED',
    actorId: actor.id,
    actorName: actor.name,
    actorRole: actor.role,
    source: 'SYSTEM',
    timestamp: now,
    reason: `Certificate generated (${certNumber}) based on rule criteria. Attendance: ${eligibility.percentage}%`,
  });

  return newCert;
}

export async function revokeCertificate(
  certId: string,
  reason: string,
  actor: { id: string; name: string; role: string }
): Promise<CertificateRecord> {
  const cert = await findCertificate(certId);
  if (!cert) throw new Error('Certificate not found');

  const now = new Date().toISOString();
  const revoked: CertificateRecord = {
    ...cert,
    status: 'REVOKED',
    revocationReason: reason,
    revokedAt: now,
    revokedBy: actor.name,
  };

  await updateDoc(doc(db, CERT_COLLECTION, cert.id), {
    status: revoked.status,
    revocationReason: reason,
    revokedAt: now,
    revokedBy: actor.name,
  });

  await recordAuditLog({
    eventId: cert.eventId,
    attendeeId: cert.registrationId,
    attendeeName: cert.participantName,
    actionType: 'CERTIFICATE_REVOKED',
    actorId: actor.id,
    actorName: actor.name,
    actorRole: actor.role,
    source: 'MANUAL',
    timestamp: now,
    reason: `Certificate ${cert.certificateNumber} revoked. Cause: ${reason}`,
  });

  return revoked;
}

export async function verifyCertificate(identifier: string): Promise<{
  found: boolean;
  certificate?: CertificateRecord;
  status: 'VALID' | 'REVOKED' | 'INVALID';
}> {
  const cert = await findCertificate(identifier);
  if (!cert) {
    return { found: false, status: 'INVALID' };
  }
  return { found: true, certificate: cert, status: cert.status };
}

export async function getCertificateById(certId: string): Promise<CertificateRecord | null> {
  const snap = await getDoc(doc(db, CERT_COLLECTION, certId));
  return snap.exists() ? (snap.data() as CertificateRecord) : null;
}

export async function fetchCertificatesForEvent(eventId: string): Promise<CertificateRecord[]> {
  const certs = await fetchWhere<CertificateRecord>(CERT_COLLECTION, 'eventId', eventId);
  return certs.sort((a, b) => b.issueDate.localeCompare(a.issueDate));
}
