import { deleteDoc, doc, getDoc, setDoc } from 'firebase/firestore';
import { db } from '../config/firebase';
import { EventStaff, StaffRole, UserProfile } from '../types';
import { clean, fetchWhere } from './firestoreUtils';

const STAFF_COLLECTION = 'eventStaff';

const PERMISSIONS_BY_ROLE: Record<StaffRole, string[]> = {
  REGISTRATION_STAFF: ['VIEW_REGISTRATIONS', 'APPROVE_REGISTRATION', 'REJECT_REGISTRATION'],
  CHECK_IN_STAFF: ['QR_SCAN', 'CHECK_IN', 'CHECK_OUT', 'RE_ENTRY', 'VIEW_ATTENDEES'],
  ATTENDANCE_MANAGER: ['QR_SCAN', 'CHECK_IN', 'SESSION_ATTENDANCE', 'MANUAL_ATTENDANCE', 'MASS_ATTENDANCE', 'VIEW_ANALYTICS'],
  EVENT_MANAGER: ['EVENT_SETTINGS', 'MANAGE_STAFF', 'MANAGE_TICKETS', 'MANAGE_FORMS', 'VIEW_ANALYTICS'],
  ORGANIZER: ['FULL_ACCESS'],
};

export async function fetchStaffForEvent(eventId: string): Promise<EventStaff[]> {
  const staff = await fetchWhere<EventStaff>(STAFF_COLLECTION, 'eventId', eventId);
  return staff.sort((a, b) => a.assignedAt.localeCompare(b.assignedAt));
}

/**
 * Assigns a staff role on an event to an existing EasyBook account, found by
 * email. The assignment is stored at `eventStaff/{eventId}_{uid}`, which is
 * the id the security rules use to recognise staff.
 *
 * Looking a user up by email needs read access to their profile, which the
 * rules give admins only. Until an invite flow or server-side lookup exists,
 * other organizers get a clear error instead of a fake, unlinked assignment.
 */
export async function assignStaffMember(
  eventId: string,
  userEmail: string,
  userName: string,
  role: StaffRole
): Promise<EventStaff> {
  const email = userEmail.trim().toLowerCase();

  let linkedUser: UserProfile | undefined;
  try {
    [linkedUser] = await fetchWhere<UserProfile>('users', 'email', email);
  } catch (e) {
    if ((e as { code?: string })?.code !== 'permission-denied') throw e;
    throw new Error(
      'You do not have permission to look up EasyBook accounts by email. Ask an admin to assign this staff member.'
    );
  }
  if (!linkedUser) {
    throw new Error(`No EasyBook account uses ${email}. They need to sign up before they can be assigned as staff.`);
  }

  const ref = doc(db, STAFF_COLLECTION, `${eventId}_${linkedUser.id}`);
  if ((await getDoc(ref)).exists()) {
    throw new Error(`${email} is already assigned to this event.`);
  }

  const newStaff: EventStaff = {
    id: ref.id,
    eventId,
    userId: linkedUser.id,
    userEmail: email,
    userName: linkedUser.name || userName,
    role,
    permissions: PERMISSIONS_BY_ROLE[role] || ['QR_SCAN'],
    assignedAt: new Date().toISOString(),
  };

  await setDoc(ref, clean(newStaff));
  return newStaff;
}

/** Events where the user has been given check-in duties. */
export async function fetchCheckInAssignments(userId: string): Promise<EventStaff[]> {
  const assignments = await fetchWhere<EventStaff>(STAFF_COLLECTION, 'userId', userId);
  return assignments.filter((s) => s.permissions.some((p) => p === 'CHECK_IN' || p === 'FULL_ACCESS'));
}

export async function removeStaffMember(staffId: string): Promise<void> {
  await deleteDoc(doc(db, STAFF_COLLECTION, staffId));
}
