import React, { useEffect, useState } from 'react';
import {
  ShieldCheck,
  ShieldAlert,
  Search,
  Download,
  Calendar,
  User,
  CheckCircle2,
  Award,
  Layers,
  AlertTriangle,
} from 'lucide-react';
import { CertificateRecord } from '../../types';
import { verifyCertificate, revokeCertificate } from '../../services/certificateService';
import { generateCertificatePDF } from '../../utils/certificatePdf';
import { useAuth } from '../../context/AuthContext';
import { formatDate, formatDateTime } from '../../utils/formatters';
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
      setErrorMessage(`Could not reach the certificate registry: ${describeFirestoreError(err)}`);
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
      alert(`Revocation failed: ${describeFirestoreError(e)}`);
    }
  };

  return (
    <div className="max-w-3xl mx-auto py-8 px-4 sm:px-6">
      {/* Header */}
      <div className="text-center mb-8">
        <div className="inline-flex p-3 rounded-2xl bg-brand-soft border border-brand-line text-brand mb-3">
          <ShieldCheck className="w-8 h-8" />
        </div>
        <h1 className="text-2xl font-bold tracking-tight text-ink">Public Certificate Verification</h1>
        <p className="mt-1 text-sm text-soft max-w-md mx-auto">
          Verify authentic EasyBook credentials against tamper-resistant attendance records.
        </p>
      </div>

      {/* Search Input Box */}
      <form onSubmit={handleSearch} className="mb-8">
        <div className="flex gap-2 p-1.5 bg-white border border-line rounded-xl">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-soft absolute left-3 top-3" />
            <input
              type="text"
              value={lookupId}
              onChange={(e) => setLookupId(e.target.value)}
              placeholder="Enter Certificate ID (e.g. EASYBOOK-CERT-2026-K7MQ2XR9TP)"
              className="w-full pl-9 pr-3 py-2 text-sm bg-wash border border-line rounded-xl text-ink font-mono placeholder:font-sans focus:outline-none focus:border-brand-line"
            />
          </div>
          <button
            type="submit"
            disabled={loading}
            className="px-5 py-2 text-sm font-semibold text-white bg-brand hover:bg-brand-deep disabled:opacity-50 rounded-xl transition-colors shrink-0"
          >
            {loading ? 'Verifying...' : 'Verify Credential'}
          </button>
        </div>
      </form>

      {/* Verification Result Card */}
      {errorMessage && (
        <div className="mb-6 p-4 rounded-xl border border-bad-line bg-bad-soft text-sm text-bad">{errorMessage}</div>
      )}

      {result.searched && (
        <div>
          {result.status === 'VALID' && result.cert && (
            <div className="bg-white border border-brand-line rounded-2xl p-6 space-y-6">
              {/* Top verification banner */}
              <div className="flex items-center justify-between pb-4 border-b border-line">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-brand-soft border border-brand-line flex items-center justify-center text-brand">
                    <CheckCircle2 className="w-6 h-6" />
                  </div>
                  <div>
                    <span className="px-2 py-0.5 text-[13px] font-mono font-bold text-brand bg-brand-soft border border-brand-line rounded">
                      AUTHENTIC & VALID CREDENTIAL
                    </span>
                    <h3 className="text-base font-semibold text-ink mt-1">
                      {result.cert.certificateNumber}
                    </h3>
                  </div>
                </div>

                <button
                  onClick={handleDownload}
                  className="flex items-center gap-1.5 px-3.5 py-1.5 text-sm font-semibold text-white bg-brand hover:bg-brand-deep rounded-xl transition-colors"
                >
                  <Download className="w-3.5 h-3.5" /> Download PDF
                </button>
              </div>

              {/* Details grid */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
                <div className="p-3 bg-wash border border-line rounded-xl">
                  <span className="text-[13px] font-mono text-soft">Participant</span>
                  <p className="text-sm font-semibold text-ink mt-0.5">
                    {result.cert.participantName}
                  </p>
                </div>

                <div className="p-3 bg-wash border border-line rounded-xl">
                  <span className="text-[13px] font-mono text-soft">
                    Certificate Type
                  </span>
                  <p className="text-sm font-semibold text-brand mt-0.5">
                    {result.cert.certificateType}
                  </p>
                  <p className="text-[13px] text-soft">Verified Achievement</p>
                </div>

                <div className="p-3 bg-wash border border-line rounded-xl">
                  <span className="text-[13px] font-mono text-soft">
                    Event & Organization
                  </span>
                  <p className="text-sm font-semibold text-ink mt-0.5">
                    {result.cert.eventName}
                  </p>
                  <p className="text-[13px] text-soft">{result.cert.organizationName}</p>
                </div>

                <div className="p-3 bg-wash border border-line rounded-xl">
                  <span className="text-[13px] font-mono text-soft">
                    Session Attendance Audit
                  </span>
                  <p className="text-sm font-semibold text-brand mt-0.5">
                    {result.cert.sessionsAttendedCount} of {result.cert.totalSessionsCount} Sessions ({result.cert.attendancePercentage}%)
                  </p>
                  <p className="text-[13px] text-soft">Exceeds completion requirements</p>
                </div>
              </div>

              {/* Issuer metadata */}
              <div className="p-3 bg-wash border border-line rounded-xl text-sm flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2">
                <div>
                  <p className="text-ink font-medium">Issued by: {result.cert.issuerName}</p>
                  <p className="text-[13px] text-soft">{result.cert.issuerDesignation}</p>
                </div>
                <div className="text-right text-[13px] text-soft">
                  <span>Issued on: {formatDate(result.cert.issueDate)}</span>
                </div>
              </div>

              {/* Organizer Revocation Control */}
              {currentUser?.role === 'ORGANIZER' && (
                <div className="pt-3 border-t border-line flex justify-end">
                  <button
                    onClick={() => setRevokeModalOpen(true)}
                    className="text-sm text-bad hover:text-bad underline"
                  >
                    Revoke this certificate (Organizer Action)
                  </button>
                </div>
              )}
            </div>
          )}

          {result.status === 'REVOKED' && (
            <div className="bg-bad-soft border border-bad-line rounded-2xl p-6 space-y-4">
              <div className="flex items-center gap-3">
                <ShieldAlert className="w-8 h-8 text-bad shrink-0" />
                <div>
                  <h3 className="text-base font-bold text-bad">
                    CERTIFICATE REVOKED BY ORGANIZER
                  </h3>
                  <p className="text-sm text-bad mt-0.5">
                    This certificate credential was formally revoked and is no longer valid.
                  </p>
                </div>
              </div>

              {result.cert && (
                <div className="p-3 bg-wash border border-bad-line rounded-xl text-sm space-y-1">
                  <p className="text-ink">
                    <span className="text-soft">Certificate ID:</span> {result.cert.certificateNumber}
                  </p>
                  <p className="text-ink">
                    <span className="text-soft">Participant:</span> {result.cert.participantName}
                  </p>
                  <p className="text-ink">
                    <span className="text-soft">Revocation Reason:</span>{''}
                    <span className="text-bad font-medium">
                      {result.cert.revocationReason || 'Violation of event requirements'}
                    </span>
                  </p>
                </div>
              )}
            </div>
          )}

          {result.status === 'INVALID' && (
            <div className="bg-white border border-line rounded-2xl p-8 text-center space-y-3">
              <div className="inline-flex p-3 rounded-full bg-tint text-soft">
                <AlertTriangle className="w-6 h-6 text-warn" />
              </div>
              <h3 className="text-sm font-semibold text-ink">No Certificate Record Found</h3>
              <p className="text-sm text-soft max-w-sm mx-auto">
                No certificate matches identifier &quot;{lookupId}&quot;. Please double check the ID from your digital pass or QR scan.
              </p>
            </div>
          )}
        </div>
      )}

      {/* REVOKE MODAL */}
      {revokeModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-ink/60">
          <div className="bg-white border border-line rounded-xl p-5 max-w-md w-full space-y-4">
            <h3 className="text-sm font-semibold text-ink">Revoke Certificate</h3>
            <p className="text-sm text-soft">
              Revocation is recorded in the permanent audit trail. Please provide the reason.
            </p>
            <textarea
              rows={3}
              required
              value={revokeReason}
              onChange={(e) => setRevokeReason(e.target.value)}
              placeholder="e.g. Audit revealed attendee missed afternoon session block..."
              className="w-full px-3 py-2 bg-wash border border-line rounded-xl text-sm text-ink"
            />
            <div className="flex justify-end gap-2">
              <button
                onClick={() => setRevokeModalOpen(false)}
                className="px-3 py-1.5 text-sm text-soft bg-tint rounded"
              >
                Cancel
              </button>
              <button
                onClick={handleRevoke}
                disabled={!revokeReason}
                className="px-4 py-1.5 text-sm font-semibold text-ink bg-bad hover:bg-bad disabled:opacity-40 rounded"
              >
                Confirm Revocation
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
