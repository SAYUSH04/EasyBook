import { httpsCallable } from 'firebase/functions';
import { functions } from '../config/firebase';

const issuePassTokenFn = httpsCallable<{ registrationId: string }, { token: string }>(functions, 'issuePassToken');

/**
 * Asks the issuePassToken Cloud Function to sign a pass for a registration.
 * The browser cannot create a valid pass itself: only the server holds the signing key.
 */
export async function requestSignedPass(registrationId: string): Promise<string> {
  const res = await issuePassTokenFn({ registrationId });
  if (!res.data?.token) throw new Error('Signing service returned no pass token');
  return res.data.token;
}

export function describePassError(err: unknown): string {
  const code = (err as { code?: string })?.code || '';
  if (code.endsWith('unauthenticated')) return 'Sign in to get your secure pass.';
  if (code.endsWith('permission-denied')) return 'This pass belongs to a different account.';
  if (code.endsWith('failed-precondition')) return 'Your pass is issued after the organizer confirms your payment.';
  if (code.endsWith('not-found')) return 'This registration has not been saved to the server yet, so no pass can be issued.';
  if (code.endsWith('internal') || code.endsWith('unavailable')) {
    return 'The pass signing service is unavailable. Try again shortly.';
  }
  return 'Could not issue a secure pass right now.';
}
