import React, { useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, Download, XCircle } from 'lucide-react';
import { CertificateRecord } from '../../types';
import { verifyCertificate, revokeCertificate } from '../../services/certificateService';
import { generateCertificatePDF } from '../../utils/certificatePdf';
import { useAuth } from '../../context/AuthContext';
import { Modal } from '../common/Modal';
import { formatDate, sentenceCase } from '../../utils/formatters';
import { describeFirestoreError } from '../../services/firestoreUtils';

/** Reads a certificate id from `#verify/<id>` (or a `/verify/<id>` path). */
function idFromLocation(): string {
  const match = (window.location.hash + ' ' + window.location.pathname).match(/verify\/([^\s/?#]+)/);
  return match ? decodeURIComponent(match[1]) : '';
}

interface CertificateVerificationViewProps {
  /** Certificate id or number from the URL (/verify/:certificateId); looked up on load. */
  initialId?: string;
}

export const CertificateVerificationView: React.FC<CertificateVerificationViewProps> = ({ initialId }) => {
  const { currentUser } = useAuth();
  const [lookupId, setLookupId] = useState<string>(() => initialId || idFromLocation());
  const [result, setResult] = useState<{
    searched: boolean;
    found: boolean;
    cert?: CertificateRecord;
    status: 'VALID' | 'REVOKED' | 'INVALID';
  }>({ searched: false, found: false, status: 'INVALID' });
  const [errorMessage, setErrorMessage] = useState('');

  const [loading, setLoading] = useState(false);
  const [revokeModalOpen, setRevokeModalOpen] = useState(false);
  const [revokeReason, setRevokeReason] = useState('');

  const handleSearch = async (e?: React.FormEvent, idOverride?: string) => {
    if (e) e.preventDefault();
    const target = (idOverride ?? lookupId).trim();
    if (!target) return;

    setLoading(true);
    setErrorMessage('');
    try {
      const res = await verifyCertificate(target);
      setResult({
        searched: true,
        found: res.found,
        cert: res.certificate,
        status: res.status,
      });
    } catch (err) {
      console.error(err);
      setResult({ searched: false, found: false, status: 'INVALID' });
      setErrorMessage(`The certificate could not be checked: ${describeFirestoreError(err)}`);
    } finally {
      setLoading(false);
    }
  };

  // Opened from a QR / share link (/verify/<id>, or legacy #verify/<id>): verify it straight away.
  useEffect(() => {
    const fromUrl = initialId || idFromLocation();
    if (fromUrl) handleSearch(undefined, fromUrl);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialId]);

  const handleDownload = async () => {
    if (result.cert) {
      await generateCertificatePDF(result.cert);
    }
  };

  const handleRevoke = async () => {
    if (!result.cert || !revokeReason) return;
    try {
      const actor = {
        id: currentUser?.id || 'user_sayush_org',
        name: currentUser?.name || 'Sayush Sunesh',
        role: currentUser?.role || 'ORGANIZER',
      };
      const updated = await revokeCertificate(result.cert.id, revokeReason, actor);
      setResult({
        searched: true,
        found: true,
        cert: updated,
        status: 'REVOKED',
      });
      setRevokeModalOpen(false);
      setRevokeReason('');
    } catch (e) {
      console.error(e);
      alert(`Certificate not revoked: ${describeFirestoreError(e)}`);
    }
  };

  return (
    <div className="page-in w-full max-w-xl mx-auto px-4 sm:px-6 pt-8 pb-12">
      <h1 className="text-2xl font-semibold">Check a certificate</h1>
      <p className="mt-1 text-soft">See whether a certificate was issued through EasyBook and is still valid.</p>

      <form onSubmit={handleSearch} className="mt-5">
        <label htmlFor="certificate-id" className="block font-medium mb-1">
          Certificate ID
        </label>
        <div className="flex flex-col sm:flex-row gap-2">
          <input
            id="certificate-id"
            type="text"
            value={lookupId}
            onChange={(e) => setLookupId(e.target.value)}
            placeholder="EASYBOOK-CERT-2026-K7MQ2XR9TP"
            autoComplete="off"
            className="field"
          />
          <button type="submit" disabled={loading} className="btn btn-primary shrink-0">
            {loading ? 'Checking...' : 'Check'}
          </button>
        </div>
      </form>

      {errorMessage && (
        <p role="alert" className="mt-6 p-3 rounded-[10px] bg-bad-soft text-bad">
          {errorMessage}
        </p>
      )}

      {result.searched && (
        <div role="status" className="page-in mt-8">
          {result.status === 'VALID' && result.cert && (
            <>
              <p className="flex items-center gap-2 p-3 rounded-[10px] bg-good-soft text-good text-lg font-semibold">
                <CheckCircle2 className="w-6 h-6 shrink-0" /> This certificate is valid
              </p>
              <dl className="mt-4 divide-y divide-line border-b border-line">
                {[
                  { label: 'Name', value: result.cert.participantName },
                  { label: 'Certificate', value: sentenceCase(result.cert.certificateType) },
                  { label: 'Event', value: result.cert.eventName },
                  { label: 'Organizer', value: result.cert.organizationName },
                  {
                    label: 'Attendance',
                    value: `${result.cert.sessionsAttendedCount} of ${result.cert.totalSessionsCount} sessions (${result.cert.attendancePercentage}%)`,
                  },
                  {
                    label: 'Signed by',
                    value: [result.cert.issuerName, result.cert.issuerDesignation].filter(Boolean).join(', '),
                  },
                  { label: 'Issued', value: formatDate(result.cert.issueDate) },
                  { label: 'ID', value: result.cert.certificateNumber },
                ].map((row) => (
                  <div key={row.label} className="py-3 grid grid-cols-[6.5rem_1fr] gap-x-4">
                    <dt className="text-soft">{row.label}</dt>
                    <dd className="font-medium break-words min-w-0">{row.value}</dd>
                  </div>
                ))}
              </dl>
              <div className="mt-5 flex flex-wrap gap-2">
                <button onClick={handleDownload} className="btn btn-primary">
                  <Download className="w-4 h-4" /> Download PDF
                </button>
                {currentUser?.role === 'ORGANIZER' && (
                  <button onClick={() => setRevokeModalOpen(true)} className="btn btn-quiet text-bad">
                    Revoke
                  </button>
                )}
              </div>
            </>
          )}

          {result.status === 'REVOKED' && (
            <>
              <p className="flex items-center gap-2 p-3 rounded-[10px] bg-bad-soft text-bad text-lg font-semibold">
                <XCircle className="w-6 h-6 shrink-0" /> This certificate was revoked
              </p>
              <p className="mt-3 text-soft">The organizer withdrew it, so it is no longer valid.</p>
              {result.cert && (
                <dl className="mt-4 divide-y divide-line border-y border-line">
                  {[
                    { label: 'Name', value: result.cert.participantName },
                    { label: 'Reason', value: result.cert.revocationReason || 'Violation of event requirements' },
                    { label: 'ID', value: result.cert.certificateNumber },
                  ].map((row) => (
                    <div key={row.label} className="py-3 grid grid-cols-[6.5rem_1fr] gap-x-4">
                      <dt className="text-soft">{row.label}</dt>
                      <dd className="font-medium break-words min-w-0">{row.value}</dd>
                    </div>
                  ))}
                </dl>
              )}
            </>
          )}

          {result.status === 'INVALID' && (
            <>
              <p className="flex items-center gap-2 p-3 rounded-[10px] bg-warn-soft text-warn text-lg font-semibold">
                <AlertTriangle className="w-6 h-6 shrink-0" /> No certificate found
              </p>
              <p className="mt-3 text-soft break-words">
                Nothing matches &quot;{lookupId}&quot;. Check the ID printed on the certificate and try again.
              </p>
            </>
          )}
        </div>
      )}

      <Modal
        isOpen={revokeModalOpen}
        onClose={() => setRevokeModalOpen(false)}
        title="Revoke this certificate?"
        subtitle="Anyone who checks it will see that it is no longer valid."
        maxWidth="md"
      >
        <label htmlFor="revoke-reason" className="block font-medium mb-1">
          Reason
        </label>
        <textarea
          id="revoke-reason"
          rows={3}
          required
          value={revokeReason}
          onChange={(e) => setRevokeReason(e.target.value)}
          className="field"
        />
        <p className="mt-1 text-sm text-soft">Shown on the certificate's page and saved in the event's history.</p>
        <div className="mt-4 flex justify-end gap-2">
          <button onClick={() => setRevokeModalOpen(false)} className="btn btn-quiet">
            Cancel
          </button>
          <button
            onClick={handleRevoke}
            disabled={!revokeReason}
            className="btn bg-bad text-white hover:brightness-90"
          >
            Revoke
          </button>
        </div>
      </Modal>
    </div>
  );
};
