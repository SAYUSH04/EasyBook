import React, { useState, useEffect } from 'react';
import { Award, QrCode } from 'lucide-react';
import { Registration, EventItem, CertificateRecord } from '../../types';
import { fetchRegistrationsForUser } from '../../services/bookingService';
import { getEventById } from '../../services/eventService';
import { getCertificateById } from '../../services/certificateService';
import { describeFirestoreError } from '../../services/firestoreUtils';
import { generateCertificatePDF } from '../../utils/certificatePdf';
import { DigitalPassModal } from '../../components/registration/DigitalPassModal';
import { Badge } from '../../components/common/Badge';
import { useAuth } from '../../context/AuthContext';
import { EmptyState } from '../../components/common/EmptyState';
import { dateParts, coverColor } from '../../utils/eventLook';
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
    <div className="w-full max-w-3xl mx-auto pt-6 pb-12 px-4 sm:px-6">
      <h1 className="text-4xl sm:text-5xl font-extrabold leading-none">My passes</h1>

      {loading ? (
        <EmptyState pose="sleep" title="Loading your passes…" />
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
        <div className="mt-5 space-y-5">
          {registrations.map((reg) => {
            const evt = eventsMap[reg.eventId];
            const issuedCert = certs.find((c) => c.registrationId === reg.id && c.status === 'VALID');
            const cover = evt ? coverColor(evt.id) : 'cover-plain';
            const when = dateParts(evt?.date);

            return (
              <article key={reg.id} className={`cover ${cover}`}>
                <div className="pl-7 pr-5 pt-5 flex gap-4">
                  {when && (
                    <p className="shrink-0 w-14 text-center font-display font-bold leading-none">
                      <span className="block text-base">{when.month}</span>
                      <span className="block text-[42px] font-extrabold leading-[0.95] tabular-nums">{when.day}</span>
                      <span className="block text-base">{when.weekday}</span>
                    </p>
                  )}
                  <div className="min-w-0">
                    <h2 className="text-2xl font-extrabold leading-[1.1] break-words">
                      {evt?.name || 'Event no longer available'}
                    </h2>
                    {evt && (
                      <p className="mt-1.5 font-medium">
                        {evt.startTime}, {evt.venue}
                      </p>
                    )}
                    <p className="mt-0.5">
                      {reg.ticketName}
                      {reg.isTeam && `, team ${reg.teamName}`}
                    </p>
                    <div className="mt-2.5 flex flex-wrap items-center gap-2">
                      <Badge status={reg.status} />
                      {reg.physicalStatus !== 'NOT_CHECKED_IN' && <Badge status={reg.physicalStatus} />}
                      <span className="text-sm tabular-nums">{reg.bookingId}</span>
                    </div>
                  </div>
                </div>

                <div className="pl-7 pr-5 pt-4 pb-4 flex flex-col sm:flex-row gap-2.5">
                  <button
                    onClick={() => setActivePass({ reg, event: evt })}
                    disabled={!evt}
                    className="btn btn-primary flex-1"
                  >
                    <QrCode className="w-5 h-5" />
                    Show pass
                  </button>
                  {issuedCert && (
                    <button onClick={() => handleDownloadCert(issuedCert)} className="btn btn-quiet flex-1">
                      <Award className="w-5 h-5" />
                      Get certificate
                    </button>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Digital Pass Modal */}
      {activePass && (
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
