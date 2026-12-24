import React, { useState, useEffect } from 'react';
import { Award, Printer } from 'lucide-react';
import { Modal } from '../common/Modal';
import { Registration, EventItem } from '../../types';
import { generateQRDataUrl, isSignedPassToken } from '../../utils/qr';
import { requestSignedPass, describePassError } from '../../services/passTokenService';
import { Badge } from '../common/Badge';
import { Mascot } from '../mascot/Mascot';
import { shortTime } from '../../utils/eventLook';
import { formatDate } from '../../utils/formatters';

interface DigitalPassModalProps {
  isOpen: boolean;
  onClose: () => void;
  registration: Registration | null;
  event: EventItem | null;
  onOpenCertificate?: () => void;
  /** Shown straight after booking, so it says so. */
  justBooked?: boolean;
}

/** Why there is no code to show yet. Only an approved booking gets one, because the door turns the others away. */
const NO_CODE: Record<string, { title: string; text: string }> = {
  PENDING: { title: 'Waiting for the organizer', text: 'Your code appears here once they approve your booking.' },
  WAITLISTED: { title: 'This event is full', text: 'Your code appears here if the organizer gives you a seat.' },
  REJECTED: { title: 'The organizer declined this booking', text: '' },
  CANCELLED: { title: 'This booking was cancelled', text: '' },
};

export const DigitalPassModal: React.FC<DigitalPassModalProps> = ({
  isOpen,
  onClose,
  registration,
  event,
  onOpenCertificate,
  justBooked = false,
}) => {
  const [qrUrl, setQrUrl] = useState<string>('');
  const [passError, setPassError] = useState<string>('');

  const noCode = registration ? NO_CODE[registration.status] : undefined;

  useEffect(() => {
    if (!registration || !isOpen || noCode) return;
    let cancelled = false;
    setQrUrl('');
    setPassError('');

    (async () => {
      let token = registration.qrPayload;
      // Only server-signed passes are ever rendered; older or missing passes are re-issued.
      if (!isSignedPassToken(token)) {
        try {
          token = await requestSignedPass(registration.id);
          registration.qrPayload = token;
        } catch (err) {
          console.warn('Secure pass issuance failed:', err);
          if (!cancelled) setPassError(describePassError(err));
          return;
        }
      }
      const url = await generateQRDataUrl(token);
      if (!cancelled) setQrUrl(url);
    })();

    return () => {
      cancelled = true;
    };
  }, [registration, isOpen]);

  if (!registration || !event) return null;

  const handlePrint = () => {
    window.print();
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={event.name}
      subtitle={`${formatDate(event.date)}, ${shortTime(event.startTime)} · ${event.venue}`}
      maxWidth="md"
    >
      <div className="space-y-4">
        {justBooked && (
          <div className="flex items-center gap-3 border-y border-line">
            <Mascot live className="w-20 shrink-0" />
            <p>
              <span className="block font-semibold">
                {registration.status === 'APPROVED' ? "You're booked" : registration.status === 'WAITLISTED' ? "You're on the waitlist" : 'Request sent'}
              </span>
              <span className="text-soft">Find this any time in My passes.</span>
            </p>
          </div>
        )}

        {noCode ? (
          <div className="p-4 bg-wash rounded-[10px]">
            <p className="font-semibold">{noCode.title}</p>
            {noCode.text && <p className="text-soft">{noCode.text}</p>}
            {registration.status === 'WAITLISTED' && !!registration.waitlistNumber && (
              <p className="text-soft">You are number {registration.waitlistNumber} on the waitlist.</p>
            )}
            {registration.status === 'REJECTED' && registration.rejectionReason && (
              <p className="text-soft break-words">Reason: {registration.rejectionReason}</p>
            )}
          </div>
        ) : (
          <div className="text-center">
            <div className="mx-auto w-full max-w-64 aspect-square flex items-center justify-center">
              {qrUrl ? (
                <img src={qrUrl} alt="Pass QR code" className="page-in w-full h-full object-contain" />
              ) : passError ? (
                <div className="px-3">
                  <p className="font-semibold text-bad">Your code isn't ready</p>
                  <p className="text-[15px]">{passError}</p>
                </div>
              ) : (
                <p className="text-soft">Getting your code…</p>
              )}
            </div>
            <p className="mt-1 font-semibold tabular-nums">{registration.bookingId}</p>
            <p className="text-soft">Show this code at the door.</p>
          </div>
        )}

        <dl className="divide-y divide-line border-y border-line [&>div]:flex [&>div]:justify-between [&>div]:gap-4 [&>div]:py-2.5 [&_dt]:text-soft [&_dd]:text-right [&_dd]:min-w-0">
          <div>
            <dt>Name</dt>
            <dd>{registration.attendeeName}</dd>
          </div>
          {registration.isTeam && (
            <div>
              <dt>Team</dt>
              <dd>
                {registration.teamName} {registration.isTeamLeader ? '(leader)' : ''}
              </dd>
            </div>
          )}
          <div>
            <dt>Booking ID</dt>
            <dd>{registration.bookingId}</dd>
          </div>
          <div>
            <dt>Ticket</dt>
            <dd>{registration.ticketName}</dd>
          </div>
          <div>
            <dt>Status</dt>
            <dd>
              <Badge status={registration.status} />
            </dd>
          </div>
          <div>
            <dt>Check-in</dt>
            <dd>
              {registration.physicalStatus === 'CHECKED_IN'
                ? `Checked in at ${registration.checkedInAt?.slice(11, 16) || 'the venue'}`
                : registration.physicalStatus === 'CHECKED_OUT'
                ? 'Checked out for now'
                : registration.physicalStatus === 'RE_ENTERED'
                ? 'Checked in again'
                : 'Not yet'}
            </dd>
          </div>
        </dl>

        {registration.certificateIssued && onOpenCertificate && (
          <button onClick={onOpenCertificate} className="btn btn-primary w-full">
            <Award className="w-5 h-5" /> Download certificate
          </button>
        )}

        {!noCode && (
          <button onClick={handlePrint} className="btn btn-quiet w-full">
            <Printer className="w-5 h-5" /> Print or save
          </button>
        )}
      </div>
    </Modal>
  );
};
