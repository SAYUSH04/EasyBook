import { doc, getDoc, setDoc } from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import { db, functions } from '../config/firebase';
import { PaymentStatus, Registration } from '../types';

/**
 * Attendees pay the organizer's UPI ID directly, and the organizer confirms each
 * payment. Every payment change runs in functions/src/payments.ts.
 */
const submitPaymentFn = httpsCallable<{ registrationId: string; reference: string }, unknown>(functions, 'submitPayment');
const reviewPaymentFn = httpsCallable<{ registrationId: string; action: PaymentAction }, unknown>(functions, 'reviewPayment');

export type PaymentAction = 'CONFIRM' | 'NOT_RECEIVED' | 'REFUNDED';

export const PAYMENT_LABELS: Record<PaymentStatus, string> = {
  DUE: 'Payment due',
  SUBMITTED: 'Payment being checked',
  PAID: 'Paid',
  RELEASED: 'Not paid, seat released',
  REFUND_DUE: 'Refund due',
  REFUNDED: 'Refunded',
};

export const isUnpaid = (reg: Registration) => reg.pricePaid > 0 && reg.paymentStatus !== 'PAID';

/** True while the attendee still has something to do, or to wait for, about their payment. */
export const hasPaymentStep = (reg: Registration) =>
  reg.paymentStatus === 'DUE' ||
  reg.paymentStatus === 'SUBMITTED' ||
  (reg.paymentStatus === 'RELEASED' && reg.status === 'CANCELLED');

/** Same pattern as firestore.rules and functions/src/booking.ts. */
export const isValidUpiId = (value: string) => /^[A-Za-z0-9._-]{2,256}@[A-Za-z][A-Za-z0-9]{1,63}$/.test(value.trim());

/** The link behind a UPI QR code: opens the payment app with the payee, amount and booking id filled in. */
export function upiLink(reg: Registration): string {
  const fields = {
    pn: reg.payeeName || '',
    am: reg.pricePaid.toFixed(2),
    cu: 'INR',
    tn: reg.bookingId,
  };
  const query = Object.entries(fields).map(([k, v]) => `${k}=${encodeURIComponent(v)}`);
  return `upi://pay?pa=${reg.payeeUpiId}&${query.join('&')}`;
}

export async function submitPayment(registrationId: string, reference: string): Promise<void> {
  await submitPaymentFn({ registrationId, reference });
}

export async function reviewPayment(registrationId: string, action: PaymentAction): Promise<void> {
  await reviewPaymentFn({ registrationId, action });
}

export interface PaymentSettings {
  upiId: string;
  payeeName: string;
}

export async function fetchPaymentSettings(eventId: string): Promise<PaymentSettings | null> {
  const snap = await getDoc(doc(db, 'paymentSettings', eventId));
  return snap.exists() ? (snap.data() as PaymentSettings) : null;
}

export async function savePaymentSettings(eventId: string, upiId: string, payeeName: string): Promise<void> {
  await setDoc(doc(db, 'paymentSettings', eventId), {
    upiId: upiId.trim(),
    payeeName: payeeName.trim(),
    updatedAt: new Date().toISOString(),
  });
}
