import React, { useState, useEffect } from 'react';
import { Award, QrCode } from 'lucide-react';
import { Registration, EventItem, CertificateRecord } from '../../types';
import { fetchRegistrationsForUser } from '../../services/bookingService';
import { getEventById } from '../../services/eventService';
import { getCertificateById } from '../../services/certificateService';
import { describeFirestoreError } from '../../services/firestoreUtils';
import { generateCertificatePDF } from '../../utils/certificatePdf';
import { DigitalPassModal } from '../../components/registration/DigitalPassModal';
import { PaymentModal } from '../../components/registration/PaymentModal';
import { hasPaymentStep, isUnpaid, PAYMENT_LABELS } from '../../services/paymentService';
import { Badge } from '../../components/common/Badge';
import { useAuth } from '../../context/AuthContext';
import { DateColumn } from '../../components/common/DateColumn';
import { EmptyState } from '../../components/common/EmptyState';
import { shortTime } from '../../utils/eventLook';
import { formatCurrency } from '../../utils/formatters';
import confetti from 'canvas-confetti';

export const MyPassesView: React.FC<{ onExploreEvents: () => void }> = ({ onExploreEvents }) => {
  const { currentUser } = useAuth();
  const [registrations, setRegistrations] = useState<Registration[]>([]);
  const [eventsMap, setEventsMap] = useState<Record<string, EventItem>>({});
  const [certs, setCerts] = useState<CertificateRecord[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [loadError, setLoadError] = useState<string>('');

  // Selected pass for modal
  const [activePass, setActivePass] = useState<{
    reg: Registration;
    event: EventItem;
  } | null>(null);

  useEffect(() => {
    async function loadAttendeeData() {
      if (!currentUser) return;
      setLoading(true);
      setLoadError('');
      try {
        const regs = await fetchRegistrationsForUser(currentUser.id);
        const eventIds = [...new Set(regs.map((r) => r.eventId))];
        const certIds = regs.flatMap((r) => (r.certificateId ? [r.certificateId] : []));
        const [events, certificates] = await Promise.all([
          // An event moved back to draft is unreadable here; the pass still lists without it.
          Promise.all(eventIds.map((id) => getEventById(id).catch(() => null))),
          Promise.all(certIds.map(getCertificateById)),
        ]);
        setEventsMap(Object.fromEntries(events.flatMap((e) => (e ? [[e.id, e]] : []))));
        setCerts(certificates.filter((c) => c !== null));
        setRegistrations(regs);
      } catch (e) {
        console.error(e);
        setLoadError(describeFirestoreError(e));
      } finally {
        setLoading(false);
      }
    }

    loadAttendeeData();
  }, [currentUser]);

  const handleDownloadCert = async (cert: CertificateRecord) => {
    confetti({
      particleCount: 80,
      spread: 70,
      origin: { y: 0.6 },
    });
    await generateCertificatePDF(cert);
  };

  return (
    <div className="page-in w-full max-w-4xl mx-auto px-4 sm:px-6 pt-6 pb-12">
      <h1 className="text-[28px] sm:text-4xl font-semibold tracking-tight">My passes</h1>

      {loading ? (
        <EmptyState title="Loading your passes…" />
      ) : loadError ? (
        <div className="py-16 text-center text-bad" role="alert">Your passes could not be loaded. {loadError}</div>
      ) : registrations.length === 0 ? (
        <EmptyState
          title="No passes yet"
          description="Book a seat and your pass will be here."
          actionLabel="Find an event"
          onAction={onExploreEvents}
        />
      ) : (
        <ul className="mt-3 divide-y divide-line">
          {registrations.map((reg) => {
            const evt = eventsMap[reg.eventId];
            const issuedCert = certs.find((c) => c.registrationId === reg.id && c.status === 'VALID');

            return (
              <li key={reg.id} className="flex flex-col sm:flex-row sm:items-center gap-3 sm:gap-5 py-5">
                <div className="flex-1 min-w-0 flex gap-3.5 sm:gap-5">
                  <DateColumn date={evt?.date} />
                  <div className="min-w-0">
                    <h2 className="text-[17px] font-semibold leading-snug break-words">{evt?.name || 'Event no longer available'}</h2>
                    <p className="text-[15px] text-soft leading-snug">
                      {evt && `${shortTime(evt.startTime)} · ${evt.venue} · `}
                      {reg.ticketName}
                      {reg.isTeam && ` · Team ${reg.teamName}`}
                    </p>
                    <div className="mt-2 flex flex-wrap items-center gap-2">
                      <Badge status={reg.status} />
                      {reg.paymentStatus && <Badge status={reg.paymentStatus} label={PAYMENT_LABELS[reg.paymentStatus]} />}
                      {reg.physicalStatus !== 'NOT_CHECKED_IN' && <Badge status={reg.physicalStatus} />}
                      <span className="text-sm text-soft tabular-nums">{reg.bookingId}</span>
                    </div>
                  </div>
                </div>

                <div className="flex gap-2 pl-[58px] sm:pl-0 shrink-0 flex-wrap">
                  {hasPaymentStep(reg) && (
                    <button onClick={() => setActivePass({ reg, event: evt })} disabled={!evt} className="btn btn-primary">
                      {reg.paymentStatus === 'DUE' ? `Pay ${formatCurrency(reg.pricePaid)}` : 'Payment details'}
                    </button>
                  )}
                  {(!isUnpaid(reg) || reg.status === 'WAITLISTED') && (
                    <button onClick={() => setActivePass({ reg, event: evt })} disabled={!evt} className="btn btn-soft">
                      {reg.status === 'APPROVED' ? (
                        <>
                          <QrCode className="w-[18px] h-[18px]" />
                          Show pass
                        </>
                      ) : (
                        'Details'
                      )}
                    </button>
                  )}
                  {issuedCert && (
                    <button onClick={() => handleDownloadCert(issuedCert)} className="btn btn-quiet">
                      <Award className="w-[18px] h-[18px]" />
                      Certificate
                    </button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {/* Digital Pass Modal */}
      {activePass && hasPaymentStep(activePass.reg) && (
        <PaymentModal
          onClose={() => setActivePass(null)}
          onSubmitted={(reg) => {
            setActivePass({ ...activePass, reg });
            setRegistrations((all) => all.map((r) => (r.id === reg.id ? reg : r)));
          }}
          registration={activePass.reg}
          event={activePass.event}
        />
      )}
      {activePass && !hasPaymentStep(activePass.reg) && (
        <DigitalPassModal
          isOpen={!!activePass}
          onClose={() => setActivePass(null)}
          registration={activePass.reg}
          event={activePass.event}
          onOpenCertificate={() => {
            const cert = certs.find((c) => c.registrationId === activePass.reg.id && c.status === 'VALID');
            if (cert) handleDownloadCert(cert);
          }}
        />
      )}
    </div>
  );
};
