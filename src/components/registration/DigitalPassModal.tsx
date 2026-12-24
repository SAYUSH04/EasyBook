import React, { useState, useEffect } from 'react';
import { Award, Printer } from 'lucide-react';
import { Modal } from '../common/Modal';
import { Registration, EventItem } from '../../types';
import { generateQRDataUrl, isSignedPassToken } from '../../utils/qr';
import { requestSignedPass, describePassError } from '../../services/passTokenService';
import { Badge } from '../common/Badge';
import { useTilt } from '../../utils/useTilt';
import { coverColor } from '../../utils/eventLook';
import { formatDate } from '../../utils/formatters';

interface DigitalPassModalProps {
  isOpen: boolean;
  onClose: () => void;
  registration: Registration | null;
  event: EventItem | null;
  onOpenCertificate?: () => void;
}

export const DigitalPassModal: React.FC<DigitalPassModalProps> = ({
  isOpen,
  onClose,
  registration,
  event,
  onOpenCertificate,
}) => {
  const [qrUrl, setQrUrl] = useState<string>('');
  const [passError, setPassError] = useState<string>('');
  const tilt = useTilt<HTMLDivElement>(6);

  useEffect(() => {
    if (!registration || !isOpen) return;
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
      title="Your pass"
      subtitle="Show this code at the door."
      cover={coverColor(event.id)}
      maxWidth="md"
    >
      <div className="space-y-4">
        <div {...tilt} className={`cover tilt !mb-7 ${coverColor(event.id)}`}>
          <div className="pl-8 pr-5 pt-5">
            <p className="text-sm font-medium">{event.organizationName}</p>
            <h3 className="text-[23px] font-bold leading-[1.15] break-words">{event.name}</h3>
            <div className="mt-3 grid grid-cols-2 gap-3">
              <div>
                <p className="font-bold text-lg leading-tight">{formatDate(event.date)}</p>
                <p>{event.startTime}</p>
              </div>
              <div className="min-w-0">
                <p className="font-bold text-lg leading-tight break-words">{event.venue}</p>
                <p>{event.location}</p>
              </div>
            </div>
          </div>

          <div className="pl-8 pr-5 pt-5 pb-5">
            <div className="mx-auto w-full max-w-64 aspect-square p-3 bg-white rounded-3xl shadow-[inset_0_3px_6px_rgb(23_19_47/.16),0_2px_0_rgb(255_255_255/.6)] flex items-center justify-center text-center">
              {qrUrl ? (
                <img src={qrUrl} alt="Pass QR code" className="w-full h-full object-contain" />
              ) : passError ? (
                <div className="px-3">
                  <p className="font-semibold text-bad">Your code isn't ready</p>
                  <p className="text-[15px]">{passError}</p>
                </div>
              ) : (
                <p className="text-soft">Getting your code…</p>
              )}
            </div>
            <p className="mt-2.5 text-center font-semibold text-lg tabular-nums">{registration.bookingId}</p>

            <div className="mt-3 flex items-end justify-between gap-3">
              <div className="min-w-0">
                <p className="font-bold text-xl leading-tight break-words">{registration.attendeeName}</p>
                <p>{registration.ticketName}</p>
                {registration.isTeam && (
                  <p>
                    Team {registration.teamName} {registration.isTeamLeader ? '(leader)' : ''}
                  </p>
                )}
              </div>
              <div className="shrink-0">
                <Badge status={registration.status} />
              </div>
            </div>
          </div>
        </div>

        <p className="text-center text-soft">
          {registration.physicalStatus === 'CHECKED_IN'
            ? `Checked in at ${registration.checkedInAt?.slice(11, 16) || 'the venue'}`
            : registration.physicalStatus === 'CHECKED_OUT'
            ? 'Checked out for now'
            : registration.physicalStatus === 'RE_ENTERED'
            ? 'Checked in again'
            : 'Not checked in yet'}
        </p>

        {/* Certificate Eligibility banner if applicable */}
        {registration.certificateIssued && onOpenCertificate && (
          <div className="p-3 bg-brand-soft border border-brand-line rounded-xl flex items-center justify-between text-sm">
            <div className="flex items-center gap-2">
              <Award className="w-4 h-4 text-brand" />
              <div>
                <p className="font-semibold text-brand">Verified E-Certificate Available</p>
                <p className="text-[13px] text-soft">Session attendance requirements verified.</p>
              </div>
            </div>
            <button
              onClick={onOpenCertificate}
              className="px-2.5 py-1 text-sm font-semibold text-ink bg-brand hover:bg-brand-deep rounded transition-colors"
            >
              View Certificate
            </button>
          </div>
        )}

        <button onClick={handlePrint} className="btn btn-quiet w-full">
          <Printer className="w-5 h-5" /> Print or save
        </button>
      </div>
    </Modal>
  );
};
