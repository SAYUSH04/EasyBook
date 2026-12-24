import React, { useEffect, useState } from 'react';
import { AlertCircle, Copy, Clock } from 'lucide-react';
import { Modal } from '../common/Modal';
import { EventItem, Registration } from '../../types';
import { describeBookingError } from '../../services/bookingService';
import { submitPayment, upiLink } from '../../services/paymentService';
import { formatCurrency, formatDateTime } from '../../utils/formatters';
import { generateQRDataUrl } from '../../utils/qr';

interface PaymentModalProps {
  onClose: () => void;
  /** Called with the updated registration once the reference number is saved. */
  onSubmitted: (registration: Registration) => void;
  registration: Registration;
  event: EventItem;
}

/** Shows the organizer's UPI QR code and collects the payment's reference number. */
export const PaymentModal: React.FC<PaymentModalProps> = ({ onClose, onSubmitted, registration, event }) => {
  const [qrUrl, setQrUrl] = useState('');
  const [reference, setReference] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [copied, setCopied] = useState(false);

  const released = registration.paymentStatus === 'RELEASED';
  const link = upiLink(registration);

  useEffect(() => {
    let cancelled = false;
    generateQRDataUrl(link).then((url) => !cancelled && setQrUrl(url));
    return () => {
      cancelled = true;
    };
  }, [link]);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(registration.payeeUpiId || '');
      setCopied(true);
    } catch {
      // The ID is on screen and can be selected by hand.
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setErrorMsg('');
    try {
      await submitPayment(registration.id, reference);
      onSubmitted({
        ...registration,
        status: 'PENDING',
        paymentStatus: 'SUBMITTED',
        paymentReference: reference.replace(/\s/g, ''),
        paymentDueAt: undefined,
        paymentNote: undefined,
      });
    } catch (err) {
      setErrorMsg(describeBookingError(err));
    } finally {
      setSubmitting(false);
    }
  };

  if (registration.paymentStatus === 'SUBMITTED') {
    return (
      <Modal isOpen onClose={onClose} title="Payment being checked" subtitle={`${event.name} • ${registration.bookingId}`} maxWidth="md">
        <div className="space-y-3 text-sm text-slate-300">
          <p>
            The organizer will look for your {formatCurrency(registration.pricePaid)} payment with reference{' '}
            <span className="font-mono text-white">{registration.paymentReference}</span>. Your seat is held until then.
          </p>
          <p>Your QR pass appears in My Passes once they confirm it. Check back there before the event.</p>
          <div className="flex justify-end pt-2">
            <button onClick={onClose} className="px-4 py-2 text-xs font-semibold text-slate-950 bg-emerald-400 hover:bg-emerald-300 rounded-lg">
              Done
            </button>
          </div>
        </div>
      </Modal>
    );
  }

  return (
    <Modal
      isOpen
      onClose={onClose}
      title={released ? 'Your seat was released' : `Pay ${formatCurrency(registration.pricePaid)} by UPI`}
      subtitle={`${event.name} • ${registration.bookingId}`}
      maxWidth="md"
    >
      <div className="space-y-4 text-xs text-slate-300">
        {registration.paymentNote && (
          <div className="p-3 bg-amber-950/40 border border-amber-800/60 rounded-lg text-amber-300">{registration.paymentNote}</div>
        )}

        {released ? (
          <p>
            This booking was not paid in time. If you did pay, enter the reference number below and we will try to get your seat back. If
            you have not paid, do not pay now. Register for the event again instead.
          </p>
        ) : (
          <>
            {registration.paymentDueAt && (
              <p className="flex items-center gap-1.5 text-amber-300">
                <Clock className="w-3.5 h-3.5 shrink-0" />
                Your seat is held until {formatDateTime(registration.paymentDueAt)}. Pay and enter the reference number before then.
              </p>
            )}
            <div className="p-4 bg-slate-950 border border-slate-800 rounded-xl flex flex-col items-center gap-3 text-center">
              {qrUrl && <img src={qrUrl} alt="UPI payment QR code" className="w-48 h-48 bg-white rounded-lg p-2" />}
              <div>
                <p className="text-slate-400">Paying {registration.payeeName}</p>
                <p className="flex items-center justify-center gap-2 mt-1">
                  <span className="font-mono text-sm text-white break-all">{registration.payeeUpiId}</span>
                  <button type="button" onClick={handleCopy} className="flex items-center gap-1 text-emerald-400 hover:text-emerald-300">
                    <Copy className="w-3.5 h-3.5" /> {copied ? 'Copied' : 'Copy'}
                  </button>
                </p>
              </div>
              <a href={link} className="sm:hidden px-4 py-2 font-semibold text-emerald-400 border border-emerald-800/60 rounded-lg">
                Open UPI app
              </a>
              <p className="text-slate-500">
                Scan the code from another screen, or copy the UPI ID into any payment app and send exactly{' '}
                {formatCurrency(registration.pricePaid)}.
              </p>
            </div>
          </>
        )}

        <form onSubmit={handleSubmit} className="space-y-2">
          <label htmlFor="upi-reference" className="block font-medium text-white">
            UPI reference number (UTR)
          </label>
          <input
            id="upi-reference"
            type="text"
            inputMode="numeric"
            autoComplete="off"
            required
            value={reference}
            onChange={(e) => setReference(e.target.value)}
            placeholder="12 digits"
            className="w-full px-3 py-2 font-mono text-sm bg-slate-950 border border-slate-800 rounded-lg text-white focus:outline-none focus:border-emerald-500"
          />
          <p className="text-slate-500">After you pay, it is shown in the payment's details in your UPI app.</p>
          {errorMsg && (
            <p role="alert" className="flex items-center gap-1.5 text-rose-300">
              <AlertCircle className="w-3.5 h-3.5 shrink-0" /> {errorMsg}
            </p>
          )}
          <div className="flex justify-end gap-3 pt-2">
            <button type="button" onClick={onClose} className="px-4 py-2 text-slate-400 hover:text-white">
              {released ? 'Close' : 'Pay later from My Passes'}
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="px-4 py-2 font-semibold text-slate-950 bg-emerald-400 hover:bg-emerald-300 disabled:opacity-50 rounded-lg"
            >
              {submitting ? 'Sending...' : 'I have paid'}
            </button>
          </div>
        </form>
      </div>
    </Modal>
  );
};
