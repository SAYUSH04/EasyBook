import React, { useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { EventItem, PaymentStatus, Registration } from '../../types';
import { useAuth } from '../../context/AuthContext';
import { describeBookingError, updateRegistrationStatus } from '../../services/bookingService';
import { describeFirestoreError } from '../../services/firestoreUtils';
import {
  fetchPaymentSettings,
  isValidUpiId,
  PAYMENT_LABELS,
  PaymentSettings,
  reviewPayment,
  savePaymentSettings,
} from '../../services/paymentService';
import { formatCurrency, formatDateTime } from '../../utils/formatters';
import { Badge } from '../common/Badge';

interface PaymentsPanelProps {
  event: EventItem;
  registrations: Registration[];
  onChanged: () => Promise<void>;
}

/** What needs the organizer first comes first. */
const ORDER: PaymentStatus[] = ['SUBMITTED', 'REFUND_DUE', 'DUE', 'PAID', 'RELEASED', 'REFUNDED'];

export const PaymentsPanel: React.FC<PaymentsPanelProps> = ({ event, registrations, onChanged }) => {
  const { currentUser } = useAuth();
  const canEditSettings = currentUser?.role === 'ADMIN' || currentUser?.id === event.organizerId;

  const [saved, setSaved] = useState<PaymentSettings | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [upiId, setUpiId] = useState('');
  const [payeeName, setPayeeName] = useState('');
  const [message, setMessage] = useState('');
  const [busyId, setBusyId] = useState('');

  useEffect(() => {
    fetchPaymentSettings(event.id)
      .then((s) => {
        setSaved(s);
        setUpiId(s?.upiId || '');
        setPayeeName(s?.payeeName || '');
        setLoaded(true);
      })
      .catch((err) => setMessage(describeFirestoreError(err)));
  }, [event.id]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isValidUpiId(upiId) || !payeeName.trim()) {
      setMessage('Enter a UPI ID such as name@okaxis, and the name on that account.');
      return;
    }
    try {
      await savePaymentSettings(event.id, upiId, payeeName);
      setSaved({ upiId: upiId.trim(), payeeName: payeeName.trim() });
      setMessage('Saved. New bookings will pay this UPI ID.');
    } catch (err) {
      setMessage(describeFirestoreError(err));
    }
  };

  const run = async (reg: Registration, action: () => Promise<void>, question?: string) => {
    if (question && !window.confirm(question)) return;
    setBusyId(reg.id);
    try {
      await action();
    } catch (err) {
      alert(`Payment not changed: ${describeBookingError(err)}`);
    }
    await onChanged();
    setBusyId('');
  };

  const payments = registrations
    .filter((r) => r.paymentStatus)
    .sort((a, b) => ORDER.indexOf(a.paymentStatus!) - ORDER.indexOf(b.paymentStatus!));

  const actionsFor = (reg: Registration) => {
    const busy = busyId === reg.id;
    switch (reg.paymentStatus) {
      case 'SUBMITTED':
        return (
          <>
            <button disabled={busy} className="btn btn-soft" onClick={() => run(reg, () => reviewPayment(reg.id, 'CONFIRM'))}>
              Confirm
            </button>
            <button
              disabled={busy}
              className="btn btn-quiet text-bad"
              onClick={() =>
                run(reg, () => reviewPayment(reg.id, 'NOT_RECEIVED'), `Ask ${reg.attendeeName} to check their reference number? Their seat stays held for 24 hours.`)
              }
            >
              Not received
            </button>
          </>
        );
      case 'DUE':
      case 'RELEASED':
        return (
          <button
            disabled={busy}
            className="btn btn-soft"
            onClick={() =>
              run(reg, () => reviewPayment(reg.id, 'CONFIRM'), `Did you receive ${formatCurrency(reg.pricePaid)} from ${reg.attendeeName}? Their pass will be issued.`)
            }
          >
            Mark as paid
          </button>
        );
      case 'PAID':
        return (
          <button
            disabled={busy}
            className="btn btn-quiet text-bad"
            onClick={() =>
              run(reg, () => updateRegistrationStatus(reg.id, 'CANCELLED'), `Cancel ${reg.attendeeName}'s ticket? You will need to send their money back yourself.`)
            }
          >
            Cancel and refund
          </button>
        );
      case 'REFUND_DUE':
        return (
          <button
            disabled={busy}
            className="btn btn-soft"
            onClick={() =>
              run(reg, () => reviewPayment(reg.id, 'REFUNDED'), `Have you sent ${formatCurrency(reg.pricePaid)} back to ${reg.attendeeName}?`)
            }
          >
            Mark refunded
          </button>
        );
      default:
        return null;
    }
  };

  return (
    <div className="space-y-8">
      <form onSubmit={handleSave} className="space-y-4">
        <div>
          <h2 className="text-lg font-semibold">Where attendees pay</h2>
          {loaded && !saved && (
            <p className="text-warn">Add your UPI ID. Tickets with a price cannot be booked until you do.</p>
          )}
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <label className="block">
            <span className="block font-medium mb-1">UPI ID</span>
            <input className="field" disabled={!canEditSettings} value={upiId} onChange={(e) => setUpiId(e.target.value)} placeholder="name@bank" />
          </label>
          <label className="block">
            <span className="block font-medium mb-1">Name on that UPI account</span>
            <input className="field" disabled={!canEditSettings} maxLength={100} value={payeeName} onChange={(e) => setPayeeName(e.target.value)} />
          </label>
        </div>
        <div className="flex items-center gap-3">
          {canEditSettings && (
            <button type="submit" disabled={!loaded} className="btn btn-primary">
              Save
            </button>
          )}
          <span role="status" className="text-soft">{message}</span>
        </div>
      </form>

      <section>
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold">Payments</h2>
            <p className="text-soft max-w-xl">
              Find each reference number and amount in your bank or UPI app before you confirm. A screenshot from the attendee is not proof.
            </p>
          </div>
          <button onClick={() => onChanged()} aria-label="Refresh" title="Refresh" className="btn btn-quiet px-3 shrink-0">
            <RefreshCw className="w-5 h-5" />
          </button>
        </div>

        {payments.length === 0 ? (
          <p className="py-10 text-center text-soft">No bookings on paid tickets yet.</p>
        ) : (
          <ul className="mt-4 divide-y divide-line border-y border-line">
            {payments.map((reg) => (
              <li key={reg.id} className="py-4 flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="font-semibold break-words">
                    {reg.attendeeName}, {formatCurrency(reg.pricePaid)}
                  </p>
                  {reg.paymentReference && (
                    <p className="break-all">
                      <span className="text-soft">UPI reference</span> <span className="font-semibold tabular-nums">{reg.paymentReference}</span>
                    </p>
                  )}
                  <p className="text-sm text-soft">
                    {reg.attendeePhone && `${reg.attendeePhone}, `}booking {reg.bookingId}
                  </p>
                  {reg.paymentDueAt && <p className="text-sm text-soft">Seat held until {formatDateTime(reg.paymentDueAt)}</p>}
                </div>
                <div className="flex flex-col items-start sm:items-end gap-2 shrink-0">
                  <Badge status={reg.paymentStatus!} label={PAYMENT_LABELS[reg.paymentStatus!]} />
                  <div className="flex gap-2">{actionsFor(reg)}</div>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
};
