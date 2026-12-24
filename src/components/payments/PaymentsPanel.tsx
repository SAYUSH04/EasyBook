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

const inputClass =
  'w-full px-3 py-2 text-xs bg-slate-950 border border-slate-800 rounded-lg text-white focus:outline-none focus:border-emerald-500 disabled:opacity-60';
const greenButton =
  'px-2 py-1 text-[11px] bg-emerald-950 text-emerald-400 border border-emerald-800 rounded hover:bg-emerald-900 disabled:opacity-50';
const redButton =
  'px-2 py-1 text-[11px] bg-rose-950 text-rose-400 border border-rose-800 rounded hover:bg-rose-900 disabled:opacity-50';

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
            <button disabled={busy} className={greenButton} onClick={() => run(reg, () => reviewPayment(reg.id, 'CONFIRM'))}>
              Confirm
            </button>
            <button
              disabled={busy}
              className={redButton}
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
            className={greenButton}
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
            className={redButton}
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
            className={greenButton}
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
    <div className="space-y-4">
      <form onSubmit={handleSave} className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-3">
        <h3 className="text-sm font-semibold text-white">Where attendees pay</h3>
        {loaded && !saved && (
          <p className="text-xs text-amber-300">Add your UPI ID. Tickets with a price cannot be booked until you do.</p>
        )}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs text-slate-300">
          <label className="space-y-1">
            <span>UPI ID</span>
            <input className={inputClass} disabled={!canEditSettings} value={upiId} onChange={(e) => setUpiId(e.target.value)} placeholder="name@bank" />
          </label>
          <label className="space-y-1">
            <span>Name on that UPI account</span>
            <input className={inputClass} disabled={!canEditSettings} maxLength={100} value={payeeName} onChange={(e) => setPayeeName(e.target.value)} />
          </label>
        </div>
        <div className="flex items-center gap-3">
          {canEditSettings && (
            <button type="submit" disabled={!loaded} className="px-3 py-1.5 text-xs font-semibold text-slate-950 bg-emerald-400 hover:bg-emerald-300 disabled:opacity-50 rounded-lg">
              Save
            </button>
          )}
          <span role="status" className="text-xs text-slate-400">{message}</span>
        </div>
      </form>

      <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-3">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-white">Payments</h3>
            <p className="text-xs text-slate-400 mt-0.5">
              Find each reference number and amount in your bank or UPI app before you confirm. A screenshot from the attendee is not proof.
            </p>
          </div>
          <button onClick={() => onChanged()} className="flex items-center gap-1 px-3 py-1.5 text-xs text-slate-300 bg-slate-800 border border-slate-700 rounded-lg">
            <RefreshCw className="w-3.5 h-3.5" /> Refresh
          </button>
        </div>

        {payments.length === 0 ? (
          <p className="py-8 text-center text-xs text-slate-500">No bookings on paid tickets yet.</p>
        ) : (
          <div className="overflow-x-auto border border-slate-800 rounded-xl">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-950 text-slate-400 uppercase font-mono text-[10px] border-b border-slate-800">
                <tr>
                  <th className="py-2.5 px-3">Attendee</th>
                  <th className="py-2.5 px-3">Amount</th>
                  <th className="py-2.5 px-3">UPI reference</th>
                  <th className="py-2.5 px-3">Payment</th>
                  <th className="py-2.5 px-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60 text-slate-300">
                {payments.map((reg) => (
                  <tr key={reg.id}>
                    <td className="py-2.5 px-3">
                      <div className="font-medium text-white">{reg.attendeeName}</div>
                      <div className="text-[10px] text-slate-500">{reg.attendeePhone}</div>
                      <div className="text-[10px] font-mono text-slate-500">{reg.bookingId}</div>
                    </td>
                    <td className="py-2.5 px-3 font-mono">{formatCurrency(reg.pricePaid)}</td>
                    <td className="py-2.5 px-3 font-mono text-white">{reg.paymentReference || '—'}</td>
                    <td className="py-2.5 px-3">
                      <Badge status={reg.paymentStatus!} label={PAYMENT_LABELS[reg.paymentStatus!]} />
                      {reg.paymentDueAt && (
                        <div className="text-[10px] text-slate-500 mt-0.5">Held until {formatDateTime(reg.paymentDueAt)}</div>
                      )}
                    </td>
                    <td className="py-2.5 px-3">
                      <div className="flex justify-end gap-1.5">{actionsFor(reg)}</div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
