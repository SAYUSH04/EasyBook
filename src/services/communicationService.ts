import { collection, doc, setDoc } from 'firebase/firestore';
import { db } from '../config/firebase';
import { CommunicationLog } from '../types';
import { clean, fetchWhere } from './firestoreUtils';

const COMM_COLLECTION = 'communications';

export async function fetchCommunicationsForEvent(eventId: string): Promise<CommunicationLog[]> {
  const comms = await fetchWhere<CommunicationLog>(COMM_COLLECTION, 'eventId', eventId);
  return comms.sort((a, b) => b.sentAt.localeCompare(a.sentAt));
}

/**
 * Records an organizer announcement in the communications log.
 *
 * No email/SMS provider is configured yet, so nothing is delivered to
 * attendees' inboxes: the entry is stored with status LOGGED, and the UI says
 * so. When a delivery provider is added, it should flip status to SENT /
 * DELIVERED only after the provider confirms.
 */
export async function sendCommunication(
  eventId: string,
  type: CommunicationLog['type'],
  subject: string,
  content: string,
  recipientFilter: string,
  recipientCount: number,
  sender: { id: string; name: string }
): Promise<CommunicationLog> {
  const ref = doc(collection(db, COMM_COLLECTION));
  const newComm: CommunicationLog = {
    id: ref.id,
    eventId,
    type,
    subject,
    content,
    recipientFilter,
    recipientCount,
    sentBy: sender.id,
    sentByName: sender.name,
    sentAt: new Date().toISOString(),
    status: 'LOGGED',
  };

  await setDoc(ref, clean(newComm));
  return newComm;
}
