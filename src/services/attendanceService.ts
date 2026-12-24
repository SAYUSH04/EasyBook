import {
  collection,
  doc,
  getDoc,
  runTransaction,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import { db } from '../config/firebase';
import {
  AttendanceBlock,
  AttendanceRecord,
  AttendanceAuditLog,
  Registration,
  PhysicalStatus,
  AttendanceSource,
} from '../types';
import { parseQRPayload } from '../utils/qr';
import { getRegistrationById, updateRegistrationFields } from './bookingService';
import { clean, commitInChunks, describeFirestoreError, fetchWhere } from './firestoreUtils';

const BLOCKS_COLLECTION = 'attendanceBlocks';
const RECORDS_COLLECTION = 'attendanceRecords';
const AUDIT_COLLECTION = 'attendanceAuditLogs';

type Actor = { id: string; name: string; role: string };

/**
 * One attendance record per (block, registration): the id is deterministic so
 * a transaction can check-and-create atomically, which is what makes duplicate
 * scans from two scanners at once impossible.
 */
function recordIdFor(blockId: string, registrationId: string): string {
  return `${blockId}__${registrationId}`;
}

// ----------------- BLOCK MANAGEMENT -----------------

function isPermissionDenied(err: unknown): boolean {
  return (err as { code?: string })?.code === 'permission-denied';
}

/**
 * Blocks for an event, sorted by order. `totalPresent` is counted from the
 * attendance records rather than kept as a stored counter, so check-in staff
 * (who may write records but not blocks) never leave it stale. Callers who
 * cannot read the event's records get the block without a live count.
 */
export async function fetchBlocksForEvent(eventId: string): Promise<AttendanceBlock[]> {
  const blocks = await fetchWhere<AttendanceBlock>(BLOCKS_COLLECTION, 'eventId', eventId);
  try {
    const records = await fetchRecordsForEvent(eventId);
    const counts = new Map<string, number>();
    records
      .filter((r) => r.status === 'PRESENT')
      .forEach((r) => counts.set(r.attendanceBlockId, (counts.get(r.attendanceBlockId) || 0) + 1));
    blocks.forEach((b) => {
      b.totalPresent = counts.get(b.id) || 0;
    });
  } catch (err) {
    if (!isPermissionDenied(err)) throw err;
  }
  return blocks.sort((a, b) => a.order - b.order);
}

export async function getActiveBlock(eventId: string): Promise<AttendanceBlock | null> {
  const blocks = await fetchBlocksForEvent(eventId);
  return blocks.find((b) => b.isActive && !b.isClosed) || null;
}

export async function createAttendanceBlock(
  eventId: string,
  title: string,
  startTime: string,
  endTime: string,
  actor: Actor
): Promise<AttendanceBlock> {
  const eventBlocks = await fetchBlocksForEvent(eventId);
  const newOrder = eventBlocks.reduce((max, b) => Math.max(max, b.order), 0) + 1;

  const ref = doc(collection(db, BLOCKS_COLLECTION));
  const newBlock: AttendanceBlock = {
    id: ref.id,
    eventId,
    title,
    order: newOrder,
    startTime,
    endTime,
    isActive: eventBlocks.length === 0, // activate if first block
    isClosed: false,
    totalPresent: 0,
    createdAt: new Date().toISOString(),
  };

  await setDoc(ref, clean(newBlock));

  await recordAuditLog({
    eventId,
    attendanceBlockId: ref.id,
    actionType: 'BLOCK_ACTIVATED',
    blockTitle: title,
    actorId: actor.id,
    actorName: actor.name,
    actorRole: actor.role,
    source: 'MANUAL',
    timestamp: new Date().toISOString(),
    reason: `Created and registered attendance block: ${title}`,
  });

  return newBlock;
}

export async function setActiveBlock(eventId: string, blockId: string, actor: Actor): Promise<void> {
  const blocks = await fetchBlocksForEvent(eventId);
  const target = blocks.find((b) => b.id === blockId);
  if (!target) throw new Error('Attendance block not found for this event.');

  const batch = writeBatch(db);
  blocks.forEach((b) => {
    if (b.id === blockId) {
      batch.update(doc(db, BLOCKS_COLLECTION, b.id), { isActive: true, isClosed: false });
    } else if (b.isActive) {
      batch.update(doc(db, BLOCKS_COLLECTION, b.id), { isActive: false });
    }
  });
  await batch.commit();

  await recordAuditLog({
    eventId,
    attendanceBlockId: blockId,
    blockTitle: target.title,
    actionType: 'BLOCK_ACTIVATED',
    actorId: actor.id,
    actorName: actor.name,
    actorRole: actor.role,
    source: 'MANUAL',
    timestamp: new Date().toISOString(),
    reason: `Switched active attendance block to: ${target.title}`,
  });
}

export async function closeBlock(eventId: string, blockId: string, actor: Actor): Promise<void> {
  const ref = doc(db, BLOCKS_COLLECTION, blockId);
  const snap = await getDoc(ref);
  if (!snap.exists() || (snap.data() as AttendanceBlock).eventId !== eventId) {
    throw new Error('Attendance block not found for this event.');
  }
  const closedTitle = (snap.data() as AttendanceBlock).title;

  await updateDoc(ref, { isActive: false, isClosed: true });

  await recordAuditLog({
    eventId,
    attendanceBlockId: blockId,
    blockTitle: closedTitle,
    actionType: 'BLOCK_CLOSED',
    actorId: actor.id,
    actorName: actor.name,
    actorRole: actor.role,
    source: 'MANUAL',
    timestamp: new Date().toISOString(),
    reason: `Organizer officially closed attendance block: ${closedTitle}`,
  });
}

// ----------------- SCAN & CHECK-IN ENGINE -----------------

export interface ScanResult {
  success: boolean;
  message: string;
  isDuplicate?: boolean;
  duplicateScanDetails?: {
    scannedAt: string;
    scannerName: string;
    blockTitle: string;
  };
  registration?: Registration;
  block?: AttendanceBlock;
  actionTaken?: 'PRIMARY_CHECK_IN' | 'SESSION_MARKED' | 'RE_ENTERED' | 'CHECKED_OUT';
  physicalStatus?: PhysicalStatus;
}

/**
 * Handles real-time scanning with duplicate check and session block attachment.
 * Database failures come back as an unsuccessful ScanResult so the scanner UI
 * can show them instead of silently doing nothing.
 */
export async function processQRScan(
  payload: string,
  currentEventId: string,
  actor: Actor,
  forcedAction?: 'CHECK_IN' | 'CHECK_OUT' | 'RE_ENTRY'
): Promise<ScanResult> {
  try {
    return await processQRScanUnsafe(payload, currentEventId, actor, forcedAction);
  } catch (err) {
    console.error('Scan failed:', err);
    return { success: false, message: `Scan not recorded: ${describeFirestoreError(err)}` };
  }
}

async function processQRScanUnsafe(
  payload: string,
  currentEventId: string,
  actor: Actor,
  forcedAction?: 'CHECK_IN' | 'CHECK_OUT' | 'RE_ENTRY'
): Promise<ScanResult> {
  const parsed = await parseQRPayload(payload);

  // Any pass that fails signature verification is rejected outright, even if
  // ids could be read out of it.
  if (!parsed.isValid) {
    return {
      success: false,
      message: parsed.error || 'Invalid QR code signature. Not an authentic EasyBook credential.',
    };
  }

  // Cross event validation
  if (parsed.eventId && parsed.eventId !== currentEventId) {
    return {
      success: false,
      message: 'Invalid Event: This ticket was issued for a different event venue.',
    };
  }

  // Find registration
  const regId = parsed.registrationId || parsed.bookingId || '';
  const registration = await getRegistrationById(regId, currentEventId);

  if (!registration) {
    return {
      success: false,
      message: `No active registration found for booking credential "${regId}".`,
    };
  }

  // A signed pass must match the registration it names exactly.
  if (parsed.method === 'SIGNED_QR' && (registration.id !== parsed.registrationId || registration.bookingId !== parsed.bookingId)) {
    return {
      success: false,
      message: 'Pass does not match the registration on record. Admission cannot be granted.',
    };
  }

  if (registration.eventId !== currentEventId) {
    return {
      success: false,
      message: 'Event Mismatch: Registration does not belong to the current active event.',
    };
  }

  if (registration.status === 'REJECTED' || registration.status === 'CANCELLED') {
    return {
      success: false,
      message: `Admission Denied: Registration is ${registration.status}. Reason: ${registration.rejectionReason || 'Organizer declined.'}`,
    };
  }

  if (registration.status === 'PENDING') {
    return {
      success: false,
      message: 'Registration is PENDING organizer approval. Admission cannot be granted.',
    };
  }

  if (registration.status === 'WAITLISTED') {
    return {
      success: false,
      message: `Attendee is on WAITLIST (Position #${registration.waitlistNumber || 'N/A'}). Has not been promoted yet.`,
    };
  }

  const activeBlock = await getActiveBlock(currentEventId);
  const now = new Date().toISOString();
  const source: AttendanceSource = parsed.method === 'SIGNED_QR' ? 'QR' : 'MANUAL';

  // Check forced physical action
  if (forcedAction === 'CHECK_OUT') {
    registration.physicalStatus = 'CHECKED_OUT';
    registration.checkedOutAt = now;
    registration.updatedAt = now;
    await updateRegistrationFields(registration.id, { physicalStatus: 'CHECKED_OUT', checkedOutAt: now, updatedAt: now });

    await recordAuditLog({
      eventId: currentEventId,
      attendeeId: registration.id,
      attendeeName: registration.attendeeName,
      actionType: 'CHECK_OUT',
      actorId: actor.id,
      actorName: actor.name,
      actorRole: actor.role,
      source,
      timestamp: now,
      reason: 'Physical departure registered at exit scanner',
    });

    return {
      success: true,
      message: `Checked out ${registration.attendeeName}. Re-entry enabled with pass.`,
      registration,
      actionTaken: 'CHECKED_OUT',
      physicalStatus: 'CHECKED_OUT',
    };
  }

  if (forcedAction === 'RE_ENTRY' || registration.physicalStatus === 'CHECKED_OUT') {
    registration.physicalStatus = 'RE_ENTERED';
    registration.reEnteredAt = now;
    registration.updatedAt = now;
    await updateRegistrationFields(registration.id, { physicalStatus: 'RE_ENTERED', reEnteredAt: now, updatedAt: now });

    await recordAuditLog({
      eventId: currentEventId,
      attendeeId: registration.id,
      attendeeName: registration.attendeeName,
      actionType: 'RE_ENTRY',
      actorId: actor.id,
      actorName: actor.name,
      actorRole: actor.role,
      source,
      timestamp: now,
      reason: 'Re-entry verified and granted at portal',
    });

    // Also record active block attendance if one exists and not marked yet
    if (activeBlock) {
      await recordBlockAttendance(currentEventId, activeBlock.id, registration, actor, source);
    }

    return {
      success: true,
      message: `Re-entry verified for ${registration.attendeeName}! Welcome back.`,
      registration,
      actionTaken: 'RE_ENTERED',
      physicalStatus: 'RE_ENTERED',
    };
  }

  // Regular In-Venue / Check-in Scan
  // 1. If not checked in physically yet:
  const isFirstAdmission = registration.physicalStatus === 'NOT_CHECKED_IN';
  if (isFirstAdmission) {
    registration.physicalStatus = 'CHECKED_IN';
    registration.checkedInAt = now;
    registration.updatedAt = now;
    await updateRegistrationFields(registration.id, { physicalStatus: 'CHECKED_IN', checkedInAt: now, updatedAt: now });

    await recordAuditLog({
      eventId: currentEventId,
      attendeeId: registration.id,
      attendeeName: registration.attendeeName,
      actionType: 'CHECK_IN',
      actorId: actor.id,
      actorName: actor.name,
      actorRole: actor.role,
      source,
      timestamp: now,
      reason: 'First-time venue check-in confirmed via QR scan',
    });
  }

  // 2. Active Session Attendance verification & DUPLICATE CHECK
  if (activeBlock) {
    const outcome = await recordBlockAttendance(currentEventId, activeBlock.id, registration, actor, source);

    if (outcome.duplicateOf) {
      return {
        success: false,
        isDuplicate: true,
        message: `DUPLICATE SCAN: ${registration.attendeeName} is already marked PRESENT for "${activeBlock.title}".`,
        duplicateScanDetails: {
          scannedAt: outcome.duplicateOf.timestamp,
          scannerName: outcome.duplicateOf.actorName,
          blockTitle: activeBlock.title,
        },
        registration,
        block: activeBlock,
      };
    }
  }

  return {
    success: true,
    message: isFirstAdmission
      ? `Primary Check-In verified for ${registration.attendeeName} (${registration.ticketName})`
      : `Session Attendance marked for "${activeBlock?.title || 'General Venue'}"`,
    registration,
    block: activeBlock || undefined,
    actionTaken: isFirstAdmission ? 'PRIMARY_CHECK_IN' : 'SESSION_MARKED',
    physicalStatus: registration.physicalStatus,
  };
}

/**
 * Marks a registration PRESENT for a block inside a transaction. If a PRESENT
 * record already exists, nothing is written and the existing record is
 * returned as `duplicateOf`.
 */
async function recordBlockAttendance(
  eventId: string,
  blockId: string,
  reg: Registration,
  actor: Actor,
  source: AttendanceSource
): Promise<{ record?: AttendanceRecord; duplicateOf?: AttendanceRecord }> {
  const blockRef = doc(db, BLOCKS_COLLECTION, blockId);
  const recordRef = doc(db, RECORDS_COLLECTION, recordIdFor(blockId, reg.id));

  const outcome = await runTransaction(db, async (tx) => {
    const [blockSnap, recordSnap] = await Promise.all([tx.get(blockRef), tx.get(recordRef)]);
    if (!blockSnap.exists()) throw new Error('Attendance block no longer exists.');

    if (recordSnap.exists() && (recordSnap.data() as AttendanceRecord).status === 'PRESENT') {
      return { duplicateOf: recordSnap.data() as AttendanceRecord, blockTitle: (blockSnap.data() as AttendanceBlock).title };
    }

    const newRec: AttendanceRecord = {
      id: recordRef.id,
      eventId,
      attendanceBlockId: blockId,
      registrationId: reg.id,
      attendeeId: reg.userId,
      attendeeName: reg.attendeeName,
      attendeeEmail: reg.attendeeEmail,
      status: 'PRESENT',
      source,
      actorId: actor.id,
      actorName: actor.name,
      actorRole: actor.role,
      timestamp: new Date().toISOString(),
    };
    tx.set(recordRef, clean(newRec));
    return { record: newRec, blockTitle: (blockSnap.data() as AttendanceBlock).title };
  });

  if (outcome.record) {
    await recordAuditLog({
      eventId,
      attendeeId: reg.id,
      attendeeName: reg.attendeeName,
      attendanceBlockId: blockId,
      blockTitle: outcome.blockTitle,
      actionType: 'QR_SCAN',
      actorId: actor.id,
      actorName: actor.name,
      actorRole: actor.role,
      source,
      timestamp: new Date().toISOString(),
      reason: `Session attendance marked present for block: ${outcome.blockTitle}`,
    });
  }

  return { record: outcome.record, duplicateOf: outcome.duplicateOf };
}

// ----------------- AUDIT TRAIL -----------------

export async function recordAuditLog(log: Omit<AttendanceAuditLog, 'id'>): Promise<void> {
  const ref = doc(collection(db, AUDIT_COLLECTION));
  const newLog: AttendanceAuditLog = { ...log, id: ref.id };
  await setDoc(ref, clean(newLog));
}

/** Audit logs, newest first. Only full-access roles may read them; others get an empty list. */
export async function fetchAuditLogsForEvent(eventId: string): Promise<AttendanceAuditLog[]> {
  try {
    const logs = await fetchWhere<AttendanceAuditLog>(AUDIT_COLLECTION, 'eventId', eventId);
    return logs.sort((a, b) => b.timestamp.localeCompare(a.timestamp));
  } catch (err) {
    if (isPermissionDenied(err)) return [];
    throw err;
  }
}

export async function fetchRecordsForEvent(eventId: string): Promise<AttendanceRecord[]> {
  return fetchWhere<AttendanceRecord>(RECORDS_COLLECTION, 'eventId', eventId);
}

// ----------------- MASS ATTENDANCE -----------------

export async function executeMassAttendance(
  eventId: string,
  blockId: string,
  registrationsToMark: Registration[],
  action: 'MARK_PRESENT' | 'UNMARK',
  actor: Actor,
  reason: string
): Promise<number> {
  const blockRef = doc(db, BLOCKS_COLLECTION, blockId);
  const blockSnap = await getDoc(blockRef);
  if (!blockSnap.exists()) throw new Error('Attendance block not found.');
  const currentBlock = blockSnap.data() as AttendanceBlock;

  if (currentBlock.eventId !== eventId) throw new Error('Attendance block does not belong to this event.');

  // Queries must be scoped to the event for the security rules; filter to the block here.
  const existing = (await fetchRecordsForEvent(eventId)).filter((r) => r.attendanceBlockId === blockId);
  const now = new Date().toISOString();
  let affectedCount = 0;

  if (action === 'MARK_PRESENT') {
    const presentIds = new Set(existing.filter((r) => r.status === 'PRESENT').map((r) => r.registrationId));
    const toMark = registrationsToMark.filter((reg) => !presentIds.has(reg.id));
    await commitInChunks(toMark, (batch, reg) => {
      const id = recordIdFor(blockId, reg.id);
      const rec: AttendanceRecord = {
        id,
        eventId,
        attendanceBlockId: blockId,
        registrationId: reg.id,
        attendeeId: reg.userId,
        attendeeName: reg.attendeeName,
        attendeeEmail: reg.attendeeEmail,
        status: 'PRESENT',
        source: 'MASS_OPERATION',
        actorId: actor.id,
        actorName: actor.name,
        actorRole: actor.role,
        timestamp: now,
      };
      batch.set(doc(db, RECORDS_COLLECTION, id), clean(rec));
    });
    affectedCount = toMark.length;
  } else {
    const regIds = new Set(registrationsToMark.map((r) => r.id));
    const toRemove = existing.filter((r) => regIds.has(r.registrationId));
    await commitInChunks(toRemove, (batch, rec) => batch.delete(doc(db, RECORDS_COLLECTION, rec.id)));
    affectedCount = toRemove.length;
  }

  await recordAuditLog({
    eventId,
    attendanceBlockId: blockId,
    blockTitle: currentBlock.title,
    actionType: 'MASS_MARK',
    actorId: actor.id,
    actorName: actor.name,
    actorRole: actor.role,
    source: 'MASS_OPERATION',
    timestamp: now,
    reason: `Mass Attendance: ${action} applied to ${affectedCount} attendees. Reason: ${reason}`,
    details: `Affected ${affectedCount} records in session "${currentBlock.title}"`,
  });

  return affectedCount;
}

// ----------------- ATTENDANCE DROP-OFF & RETENTION -----------------

export interface DropOffAnalysis {
  registeredCount: number;
  checkedInCount: number;
  blockStats: {
    blockId: string;
    title: string;
    order: number;
    presentCount: number;
    retentionFromPreviousPct: number;
    dropOffFromPreviousCount: number;
    dropOffSummary?: string;
  }[];
  overallRetentionPct: number;
  largestDropOffBlock?: string;
}

export async function calculateAttendanceDropOff(
  eventId: string,
  registeredCount: number,
  checkedInCount: number
): Promise<DropOffAnalysis> {
  const blocks = await fetchBlocksForEvent(eventId);
  const records = await fetchRecordsForEvent(eventId);

  const blockStats = blocks.map((block, idx) => {
    const presentInBlock = records.filter(
      (r) => r.attendanceBlockId === block.id && r.status === 'PRESENT'
    ).length;

    let retentionFromPreviousPct = 100;
    let dropOffFromPreviousCount = 0;

    if (idx === 0) {
      // Compared to Checked-in count
      if (checkedInCount > 0) {
        retentionFromPreviousPct = Math.round((presentInBlock / checkedInCount) * 100);
        dropOffFromPreviousCount = Math.max(0, checkedInCount - presentInBlock);
      }
    } else {
      const prevBlock = blocks[idx - 1];
      const prevPresent = records.filter(
        (r) => r.attendanceBlockId === prevBlock.id && r.status === 'PRESENT'
      ).length;

      if (prevPresent > 0) {
        retentionFromPreviousPct = Math.round((presentInBlock / prevPresent) * 100);
        dropOffFromPreviousCount = Math.max(0, prevPresent - presentInBlock);
      }
    }

    const dropOffSummary =
      dropOffFromPreviousCount > 0
        ? `${dropOffFromPreviousCount} attendees did not continue to this session (${100 - retentionFromPreviousPct}% drop)`
        : 'Full retention maintained';

    return {
      blockId: block.id,
      title: block.title,
      order: block.order,
      presentCount: presentInBlock,
      retentionFromPreviousPct,
      dropOffFromPreviousCount,
      dropOffSummary,
    };
  });

  // Calculate largest drop-off
  let maxDrop = -1;
  let largestDropBlock: string | undefined;

  blockStats.forEach((s) => {
    if (s.dropOffFromPreviousCount > maxDrop) {
      maxDrop = s.dropOffFromPreviousCount;
      largestDropBlock = s.title;
    }
  });

  const lastBlock = blockStats[blockStats.length - 1];
  const overallRetentionPct =
    checkedInCount > 0 && lastBlock
      ? Math.round((lastBlock.presentCount / checkedInCount) * 100)
      : 0;

  return {
    registeredCount,
    checkedInCount,
    blockStats,
    overallRetentionPct,
    largestDropOffBlock: maxDrop > 0 ? largestDropBlock : 'None (High Retention)',
  };
}
