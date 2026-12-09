import {
  collection,
  getDocs,
  query,
  where,
  writeBatch,
  WriteBatch,
} from 'firebase/firestore';
import { db } from '../config/firebase';

/**
 * Firestore rejects fields whose value is `undefined`. Our domain objects use
 * optional fields freely, so strip them (recursively) before every write.
 */
export function clean<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((v) => clean(v)) as unknown as T;
  }
  if (value && typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v !== undefined) out[k] = clean(v);
    }
    return out as T;
  }
  return value;
}

/** Fetch every document in `collectionName` whose `field` equals `value`. */
export async function fetchWhere<T>(collectionName: string, field: string, value: unknown): Promise<T[]> {
  const snap = await getDocs(query(collection(db, collectionName), where(field, '==', value)));
  return snap.docs.map((d) => ({ ...(d.data() as T), id: d.id }));
}

/**
 * Run a list of batch operations, committing every 450 writes so we stay
 * under Firestore's 500-writes-per-batch limit.
 */
export async function commitInChunks<T>(items: T[], apply: (batch: WriteBatch, item: T) => void): Promise<void> {
  const CHUNK = 450;
  for (let i = 0; i < items.length; i += CHUNK) {
    const batch = writeBatch(db);
    items.slice(i, i + CHUNK).forEach((item) => apply(batch, item));
    await batch.commit();
  }
}

/** Human-readable message for a Firestore error, for surfacing in the UI. */
export function describeFirestoreError(err: unknown): string {
  const code = (err as { code?: string })?.code;
  if (code === 'permission-denied') {
    return 'The database refused this change (permission denied). Make sure you are signed in with an account that can manage this event.';
  }
  if (code === 'unavailable') {
    return 'The database is unreachable right now. Check your connection and try again.';
  }
  return (err as Error)?.message || 'Unexpected database error.';
}
