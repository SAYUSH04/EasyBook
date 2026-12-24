import React, { useState, useEffect } from 'react';
import {
  QrCode,
  Users,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  Clock,
  Play,
  CheckSquare,
  ShieldCheck,
  Plus,
  RefreshCw,
  LogOut,
  LogIn,
  Filter,
  Search,
  Sliders,
  Sparkles,
} from 'lucide-react';
import {
  EventItem,
  AttendanceBlock,
  AttendanceRecord,
  AttendanceAuditLog,
  Registration,
} from '../../types';
import {
  fetchBlocksForEvent,
  fetchRecordsForEvent,
  fetchAuditLogsForEvent,
  createAttendanceBlock,
  setActiveBlock,
  closeBlock,
  processQRScan,
  executeMassAttendance,
  calculateAttendanceDropOff,
  DropOffAnalysis,
  ScanResult,
} from '../../services/attendanceService';
import { describeFirestoreError } from '../../services/firestoreUtils';
import { fetchRegistrationsForEvent } from '../../services/bookingService';
import { useAuth } from '../../context/AuthContext';
import { CameraScanner } from './CameraScanner';
import { Badge } from '../common/Badge';
import { Modal } from '../common/Modal';
import { formatTime, formatDateTime } from '../../utils/formatters';

interface AttendanceWorkspaceProps {
  event: EventItem;
  onRefreshEvent?: () => void;
  /** Set for assigned staff. Leave out for the event's organizer and admins, who can do everything. */
  staffPermissions?: string[];
}

export const AttendanceWorkspace: React.FC<AttendanceWorkspaceProps> = ({ event, onRefreshEvent, staffPermissions }) => {
  const { currentUser } = useAuth();

  // These mirror firestore.rules, so staff only see buttons that will work for them.
  const fullAccess = !staffPermissions || staffPermissions.includes('FULL_ACCESS');
  const canManageSessions =
    fullAccess || staffPermissions.some((p) => ['MANUAL_ATTENDANCE', 'MASS_ATTENDANCE', 'SESSION_ATTENDANCE'].includes(p));
  const canMassMark = fullAccess || staffPermissions.includes('MASS_ATTENDANCE');

  // State
  const [blocks, setBlocks] = useState<AttendanceBlock[]>([]);
  const [records, setRecords] = useState<AttendanceRecord[]>([]);
  const [registrations, setRegistrations] = useState<Registration[]>([]);
  const [auditLogs, setAuditLogs] = useState<AttendanceAuditLog[]>([]);
  const [dropOff, setDropOff] = useState<DropOffAnalysis | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [loadError, setLoadError] = useState<string>('');

  // Active Sub-tab in Attendance Workspace
  const [subTab, setSubTab] = useState<'live' | 'matrix' | 'blocks' | 'audit'>('live');

  // Scanner Simulator / Live Scan State
  const [scanInput, setScanInput] = useState<string>('');
  const [scanMode, setScanMode] = useState<'AUTO' | 'CHECK_OUT' | 'RE_ENTRY'>('AUTO');
  const [lastScanResult, setLastScanResult] = useState<ScanResult | null>(null);
  const [isScanning, setIsScanning] = useState<boolean>(false);

  // New Block Modal
  const [showAddBlockModal, setShowAddBlockModal] = useState<boolean>(false);
  const [newBlockTitle, setNewBlockTitle] = useState<string>('');
  const [newBlockStart, setNewBlockStart] = useState<string>('02:00 PM');
  const [newBlockEnd, setNewBlockEnd] = useState<string>('04:00 PM');

  // Mass Attendance Modal
  const [showMassModal, setShowMassModal] = useState<boolean>(false);
  const [massAction, setMassAction] = useState<'MARK_PRESENT' | 'UNMARK'>('MARK_PRESENT');
  const [massReason, setMassReason] = useState<string>('Auditorium mass attendance verification');
  const [massFilterDept, setMassFilterDept] = useState<string>('ALL');

  // Filter & Search
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [deptFilter, setDeptFilter] = useState<string>('ALL');

  const loadData = async () => {
    setLoading(true);
    setLoadError('');
    try {
      const [blks, recs, regs, logs] = await Promise.all([
        fetchBlocksForEvent(event.id),
        fetchRecordsForEvent(event.id),
        fetchRegistrationsForEvent(event.id),
        fetchAuditLogsForEvent(event.id),
      ]);

      setBlocks(blks);
      setRecords(recs);
      setRegistrations(regs);
      setAuditLogs(logs);

      // Calculate checked-in count
      const checkedInCount = regs.filter((r) => r.physicalStatus !== 'NOT_CHECKED_IN').length;
      const dropAnalysis = await calculateAttendanceDropOff(event.id, regs.length, checkedInCount);
      setDropOff(dropAnalysis);
    } catch (e) {
      console.error(e);
      setLoadError(describeFirestoreError(e));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [event.id]);

  const activeBlock = blocks.find((b) => b.isActive && !b.isClosed);

  // Handle Scanning
  const handleExecuteScan = async (payloadToProcess?: string) => {
    const targetPayload = payloadToProcess || scanInput;
    if (!targetPayload.trim()) return;

    setIsScanning(true);
    const actor = {
      id: currentUser?.id || '',
      name: currentUser?.name || '',
      role: currentUser?.role || 'ORGANIZER',
    };

    const forced = scanMode === 'CHECK_OUT' ? 'CHECK_OUT' : scanMode === 'RE_ENTRY' ? 'RE_ENTRY' : undefined;

    const result = await processQRScan(targetPayload.trim(), event.id, actor, forced);
    setLastScanResult(result);
    setIsScanning(false);
    setScanInput('');

    // Refresh in the background, so the next person can be scanned straight away.
    void loadData().then(() => onRefreshEvent?.());
  };

  // Block management
  const handleActivateBlock = async (blockId: string) => {
    const actor = {
      id: currentUser?.id || '',
      name: currentUser?.name || '',
      role: currentUser?.role || 'ORGANIZER',
    };
    try {
      await setActiveBlock(event.id, blockId, actor);
    } catch (err) {
      console.error(err);
      alert(`Block not activated: ${describeFirestoreError(err)}`);
    }
    await loadData();
  };

  const handleCloseBlock = async (blockId: string) => {
    const actor = {
      id: currentUser?.id || '',
      name: currentUser?.name || '',
      role: currentUser?.role || 'ORGANIZER',
    };
    try {
      await closeBlock(event.id, blockId, actor);
    } catch (err) {
      console.error(err);
      alert(`Block not closed: ${describeFirestoreError(err)}`);
    }
    await loadData();
  };

  const handleCreateBlockSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newBlockTitle) return;
    const actor = {
      id: currentUser?.id || '',
      name: currentUser?.name || '',
      role: currentUser?.role || 'ORGANIZER',
    };
    try {
      await createAttendanceBlock(event.id, newBlockTitle, newBlockStart, newBlockEnd, actor);
    } catch (err) {
      console.error(err);
      alert(`Block not created: ${describeFirestoreError(err)}`);
      return;
    }
    setShowAddBlockModal(false);
    setNewBlockTitle('');
    await loadData();
  };

  // Mass Attendance execution
  const handleMassAttendanceSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeBlock) return;

    const actor = {
      id: currentUser?.id || '',
      name: currentUser?.name || '',
      role: currentUser?.role || 'ORGANIZER',
    };

    let targetRegs = registrations.filter((r) => r.status === 'APPROVED');
    if (massFilterDept !== 'ALL') {
      targetRegs = targetRegs.filter((r) => r.attendeeDept === massFilterDept);
    }

    try {
      await executeMassAttendance(event.id, activeBlock.id, targetRegs, massAction, actor, massReason);
    } catch (err) {
      console.error(err);
      alert(`Mass attendance not applied: ${describeFirestoreError(err)}`);
      return;
    }

    setShowMassModal(false);
    await loadData();
  };

  // Unique departments for filter
  const departments = Array.from(
    new Set(registrations.map((r) => r.attendeeDept).filter(Boolean) as string[])
  );

  const filteredRegistrations = registrations.filter((r) => {
    const matchesSearch =
      r.attendeeName.toLowerCase().includes(searchQuery.toLowerCase()) ||
      r.bookingId.toLowerCase().includes(searchQuery.toLowerCase()) ||
      (r.teamName && r.teamName.toLowerCase().includes(searchQuery.toLowerCase()));

    const matchesDept = deptFilter === 'ALL' || r.attendeeDept === deptFilter;
    return matchesSearch && matchesDept;
  });

  return (
    <div className="space-y-6">
      {loadError && (
        <div role="alert" className="p-3 bg-bad-soft border border-bad-line rounded-xl text-bad text-sm">
          Attendance could not be loaded. {loadError}
        </div>
      )}
      {/* Top Banner: Active Session Block Controller & Quick Stats */}
      <div className="bg-white border border-line rounded-xl p-5">
        <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-4 pb-4 border-b border-line">
          <div>
            <div className="flex items-center gap-2">
              <span className="w-2.5 h-2.5 rounded-full bg-brand animate-pulse" />
              <h2 className="text-base font-semibold text-ink">Live Attendance Operations Engine</h2>
            </div>
            <p className="text-sm text-soft mt-0.5">
              Session-aware attendance tracks real block-level retention, duplicate scans, and re-entry.
            </p>
          </div>

          <div className="flex items-center gap-2">
            {canManageSessions && (
              <button
                onClick={() => setShowAddBlockModal(true)}
                className="flex items-center gap-1.5 px-3 py-1.5 text-sm font-medium text-brand bg-brand-soft border border-brand-line rounded-xl hover:bg-brand-soft"
              >
                <Plus className="w-3.5 h-3.5" />
                New Block
              </button>
            )}
            <button
              onClick={loadData}
              className="p-1.5 text-soft hover:text-ink bg-tint border border-line rounded-xl"
              title="Refresh attendance records"
            >
              <RefreshCw className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Active Block Status bar */}
        <div className="mt-4 grid grid-cols-1 md:grid-cols-4 gap-3">
          <div className="p-3 bg-wash border border-line rounded-xl">
            <span className="text-[13px] font-mono text-soft">
              Active Session Block
            </span>
            <p className="text-sm font-semibold text-brand mt-1 truncate">
              {activeBlock ? activeBlock.title : 'No Session Block Active'}
            </p>
            <p className="text-[13px] text-soft">
              {activeBlock ? `${activeBlock.startTime} - ${activeBlock.endTime}` : 'Activate a block below'}
            </p>
          </div>

          <div className="p-3 bg-wash border border-line rounded-xl">
            <span className="text-[13px] font-mono text-soft">
              Current Session Present
            </span>
            <p className="text-lg font-bold font-mono text-ink mt-0.5">
              {activeBlock ? activeBlock.totalPresent : 0}
            </p>
            <p className="text-[13px] text-soft">
              in active checkpoint session
            </p>
          </div>

          <div className="p-3 bg-wash border border-line rounded-xl">
            <span className="text-[13px] font-mono text-soft">
              Physical In-Venue
            </span>
            <p className="text-lg font-bold font-mono text-brand mt-0.5">
              {registrations.filter((r) => r.physicalStatus === 'CHECKED_IN' || r.physicalStatus === 'RE_ENTERED').length}
            </p>
            <p className="text-[13px] text-soft">
              {registrations.filter((r) => r.physicalStatus === 'CHECKED_OUT').length} stepped out
            </p>
          </div>

          <div className="p-3 bg-wash border border-line rounded-xl">
            <span className="text-[13px] font-mono text-soft">
              Drop-Off Retention
            </span>
            <p className="text-lg font-bold font-mono text-warn mt-0.5">
              {dropOff?.overallRetentionPct ?? 100}%
            </p>
            <p className="text-[13px] text-soft truncate">
              Peak Drop: {dropOff?.largestDropOffBlock || 'None'}
            </p>
          </div>
        </div>
      </div>

      {/* Navigation Sub-Tabs */}
      <div className="flex items-center justify-between gap-2 border-b border-line pb-2 overflow-x-auto">
        <div className="flex items-center gap-2 shrink-0">
          <button
            onClick={() => setSubTab('live')}
            className={`px-3 py-1.5 text-sm font-medium rounded-xl transition-colors flex items-center gap-1.5 ${
              subTab === 'live'
                ? 'bg-tint text-brand border border-line'
                : 'text-soft hover:text-ink'
            }`}
          >
            <QrCode className="w-3.5 h-3.5" />
            Live Check-In & Scanner
          </button>

          <button
            onClick={() => setSubTab('matrix')}
            className={`px-3 py-1.5 text-sm font-medium rounded-xl transition-colors flex items-center gap-1.5 ${
              subTab === 'matrix'
                ? 'bg-tint text-brand border border-line'
                : 'text-soft hover:text-ink'
            }`}
          >
            <Users className="w-3.5 h-3.5" />
            Session Attendance Matrix
          </button>

          <button
            onClick={() => setSubTab('blocks')}
            className={`px-3 py-1.5 text-sm font-medium rounded-xl transition-colors flex items-center gap-1.5 ${
              subTab === 'blocks'
                ? 'bg-tint text-brand border border-line'
                : 'text-soft hover:text-ink'
            }`}
          >
            <Clock className="w-3.5 h-3.5" />
            Attendance Blocks ({blocks.length})
          </button>

          {fullAccess && (
            <button
              onClick={() => setSubTab('audit')}
              className={`px-3 py-1.5 text-sm font-medium rounded-xl transition-colors flex items-center gap-1.5 ${
                subTab === 'audit'
                  ? 'bg-tint text-brand border border-line'
                  : 'text-soft hover:text-ink'
              }`}
            >
              <ShieldCheck className="w-3.5 h-3.5" />
              Audit Trail ({auditLogs.length})
            </button>
          )}
        </div>

        {subTab === 'matrix' && activeBlock && canMassMark && (
          <button
            onClick={() => setShowMassModal(true)}
            className="flex items-center gap-1.5 px-3 py-1 text-sm font-medium text-warn bg-warn-soft border border-warn-line rounded-xl hover:bg-warn-soft"
          >
            <CheckSquare className="w-3.5 h-3.5" />
            Mass Attendance
          </button>
        )}
      </div>

      {/* TAB 1: LIVE CHECK-IN & SCANNER CONSOLE */}
      {subTab === 'live' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Left Column: Live Scan Input & Duplicate Detector */}
          <div className="lg:col-span-6 space-y-4">
            <div className="bg-white border border-line rounded-xl p-5">
              <h3 className="text-sm font-semibold text-ink mb-1 flex items-center gap-2">
                <QrCode className="w-4 h-4 text-brand" />
                Live QR Badge Scanner
              </h3>
              <p className="text-[13px] text-soft mb-4">
                Scan passes with this device's camera or a handheld scanner, or type a booking ID.
              </p>

              {/* Mode Selector (Auto / Check-out / Re-entry) */}
              <div className="grid grid-cols-3 gap-2 mb-4">
                <button
                  onClick={() => setScanMode('AUTO')}
                  className={`px-2 py-1.5 text-sm font-medium rounded-xl border flex items-center justify-center gap-1.5 ${
                    scanMode === 'AUTO'
                      ? 'bg-brand-soft text-brand border-brand-line font-semibold'
                      : 'bg-wash text-soft border-line hover:border-line'
                  }`}
                >
                  <LogIn className="w-3.5 h-3.5" /> Check-In / Session
                </button>
                <button
                  onClick={() => setScanMode('CHECK_OUT')}
                  className={`px-2 py-1.5 text-sm font-medium rounded-xl border flex items-center justify-center gap-1.5 ${
                    scanMode === 'CHECK_OUT'
                      ? 'bg-brand-soft text-brand border-brand-line font-semibold'
                      : 'bg-wash text-soft border-line hover:border-line'
                  }`}
                >
                  <LogOut className="w-3.5 h-3.5" /> Check-Out
                </button>
                <button
                  onClick={() => setScanMode('RE_ENTRY')}
                  className={`px-2 py-1.5 text-sm font-medium rounded-xl border flex items-center justify-center gap-1.5 ${
                    scanMode === 'RE_ENTRY'
                      ? 'bg-brand-soft text-brand border-brand-line font-semibold'
                      : 'bg-wash text-soft border-line hover:border-line'
                  }`}
                >
                  <RefreshCw className="w-3.5 h-3.5" /> Re-Entry
                </button>
              </div>

              <CameraScanner onScan={handleExecuteScan} />

              {/* Scan Feedback Box: Duplicate Detection / Success */}
              {lastScanResult && (
                <div
                  role="status"
                  className={`mb-4 p-4 rounded-xl border ${
                    lastScanResult.isDuplicate
                      ? 'bg-warn-soft border-warn-line text-warn'
                      : lastScanResult.success
                      ? 'bg-brand-soft border-brand-line text-brand'
                      : 'bg-bad-soft border-bad-line text-bad'
                  }`}
                >
                  <div className="flex items-start gap-3">
                    {lastScanResult.isDuplicate ? (
                      <AlertTriangle className="w-5 h-5 text-warn shrink-0 mt-0.5" />
                    ) : lastScanResult.success ? (
                      <CheckCircle2 className="w-5 h-5 text-brand shrink-0 mt-0.5" />
                    ) : (
                      <XCircle className="w-5 h-5 text-bad shrink-0 mt-0.5" />
                    )}

                    <div className="flex-1 text-sm">
                      <p className="font-semibold text-sm">
                        {lastScanResult.isDuplicate
                          ? 'SUSPICIOUS / DUPLICATE SCAN DETECTED'
                          : lastScanResult.success
                          ? 'VERIFICATION SUCCESSFUL'
                          : 'VALIDATION ERROR'}
                      </p>
                      <p className="mt-1">{lastScanResult.message}</p>

                      {/* Duplicate details */}
                      {lastScanResult.duplicateScanDetails && (
                        <div className="mt-2.5 p-2 bg-wash border border-warn-line rounded text-[13px] space-y-0.5">
                          <p className="text-ink font-medium">Prior Scan Record:</p>
                          <p className="text-soft">
                            Timestamp: {formatDateTime(lastScanResult.duplicateScanDetails.scannedAt)}
                          </p>
                          <p className="text-soft">
                            Scanner Staff: {lastScanResult.duplicateScanDetails.scannerName}
                          </p>
                          <p className="text-soft">
                            Block: {lastScanResult.duplicateScanDetails.blockTitle}
                          </p>
                        </div>
                      )}

                      {/* Participant Details Card */}
                      {lastScanResult.registration && (
                        <div className="mt-2.5 pt-2 border-t border-current/20 flex items-center justify-between text-[13px]">
                          <span>
                            {lastScanResult.registration.attendeeName} • {lastScanResult.registration.ticketName}
                          </span>
                          <Badge status={lastScanResult.registration.physicalStatus} />
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {/* Input box */}
              <div className="flex gap-2">
                <input
                  type="text"
                  value={scanInput}
                  onChange={(e) => setScanInput(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && handleExecuteScan()}
                  placeholder="Paste QR payload, Booking ID (e.g. BK-7KQ2M9XA), or Registration ID"
                  className="flex-1 px-3 py-2 text-sm bg-wash border border-line rounded-xl text-ink font-mono placeholder:font-sans focus:outline-none focus:border-brand-line"
                />
                <button
                  onClick={() => handleExecuteScan()}
                  disabled={isScanning || !scanInput.trim()}
                  className="px-4 py-2 text-sm font-semibold text-white bg-brand hover:bg-brand-deep disabled:opacity-40 rounded-xl transition-colors"
                >
                  {isScanning ? 'Verifying...' : 'Process'}
                </button>
              </div>

              {/* Quick Simulation Badge Chips */}
              <div className="mt-4 pt-3 border-t border-line">
                <span className="text-[13px] font-mono text-soft">
                  Quick check-in (tap to check this person in)
                </span>
                <div className="flex flex-wrap gap-1.5 mt-2">
                  {registrations.slice(0, 4).map((reg) => (
                    <button
                      key={reg.id}
                      onClick={() => handleExecuteScan(reg.qrPayload || reg.bookingId)}
                      className="px-2.5 py-1 text-[13px] bg-wash hover:bg-tint border border-line hover:border-line text-ink rounded transition-colors"
                    >
                      {reg.attendeeName} ({reg.bookingId})
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>

          {/* Right Column: Attendance Drop-Off Intelligence & Recent Scans */}
          <div className="lg:col-span-6 space-y-4">
            {/* Session Drop-off Intelligence */}
            {dropOff && (
              <div className="bg-white border border-line rounded-xl p-5">
                <div className="flex items-center justify-between mb-2">
                  <h3 className="text-sm font-semibold text-ink flex items-center gap-2">
                    <Sparkles className="w-3.5 h-3.5 text-brand" />
                    Attendance Drop-Off Intelligence
                  </h3>
                  <span className="text-[13px] font-mono text-brand">
                    Retention: {dropOff.overallRetentionPct}%
                  </span>
                </div>
                <p className="text-[13px] text-soft mb-3">
                  Session-to-session retention calculated from live block records.
                </p>

                <div className="space-y-2.5">
                  {dropOff.blockStats.map((bs, i) => (
                    <div key={bs.blockId} className="space-y-1">
                      <div className="flex items-center justify-between text-[13px]">
                        <span className="text-ink truncate max-w-[220px]">
                          {bs.order}. {bs.title}
                        </span>
                        <div className="flex items-center gap-2 font-mono">
                          <span className="text-ink font-semibold">{bs.presentCount} present</span>
                          <span
                            className={`text-[13px] px-1.5 py-0.2 rounded ${
                              bs.retentionFromPreviousPct >= 90
                                ? 'bg-brand-soft text-brand'
                                : bs.retentionFromPreviousPct >= 75
                                ? 'bg-warn-soft text-warn'
                                : 'bg-bad-soft text-bad'
                            }`}
                          >
                            {bs.retentionFromPreviousPct}% ret.
                          </span>
                        </div>
                      </div>
                      <div className="w-full h-1.5 bg-wash rounded-full overflow-hidden">
                        <div
                          className="h-full bg-brand rounded-full"
                          style={{ width: `${bs.retentionFromPreviousPct}%` }}
                        />
                      </div>
                      {bs.dropOffFromPreviousCount > 0 && (
                        <p className="text-[13px] text-warn font-mono">
                          ↳ {bs.dropOffSummary}
                        </p>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Recent Scans feed */}
            {fullAccess && (
              <div className="bg-white border border-line rounded-xl p-5">
                <h3 className="text-sm font-semibold text-ink mb-2">Recent Scans & Activity</h3>
                <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
                  {auditLogs.slice(0, 6).map((log) => (
                    <div
                      key={log.id}
                      className="p-2 bg-wash border border-line rounded-xl text-[13px] flex items-center justify-between"
                    >
                      <div>
                        <p className="text-ink font-medium">{log.attendeeName || log.reason}</p>
                        <p className="text-[13px] text-soft">
                          {log.actionType} • by {log.actorName} ({log.source})
                        </p>
                      </div>
                      <span className="text-[13px] font-mono text-soft shrink-0">
                        {formatTime(log.timestamp.slice(11, 16))}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: SESSION ATTENDANCE MATRIX */}
      {subTab === 'matrix' && (
        <div className="bg-white border border-line rounded-xl p-5 space-y-4">
          <div className="flex flex-col sm:flex-row items-center justify-between gap-3">
            <div className="relative w-full sm:w-72">
              <Search className="w-3.5 h-3.5 text-soft absolute left-3 top-2.5" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search attendee, booking ID, or team..."
                className="w-full pl-8 pr-3 py-1.5 text-sm bg-wash border border-line rounded-xl text-ink"
              />
            </div>

            <div className="flex items-center gap-2 w-full sm:w-auto justify-end">
              <select
                value={deptFilter}
                onChange={(e) => setDeptFilter(e.target.value)}
                className="px-2.5 py-1.5 text-sm bg-wash border border-line rounded-xl text-ink"
              >
                <option value="ALL">All Departments</option>
                {departments.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Matrix Table */}
          <div className="overflow-x-auto border border-line rounded-xl">
            <table className="w-full text-left text-sm">
              <thead className="bg-wash text-soft font-mono text-[13px] border-b border-line">
                <tr>
                  <th className="py-2.5 px-3">Attendee / Team</th>
                  <th className="py-2.5 px-3">Ticket</th>
                  <th className="py-2.5 px-3">Physical Presence</th>
                  {blocks.map((b) => (
                    <th key={b.id} className="py-2.5 px-3 text-center">
                      <span className="truncate block max-w-[120px]" title={b.title}>
                        {b.title}
                      </span>
                    </th>
                  ))}
                  <th className="py-2.5 px-3 text-right">Attendance %</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line text-ink">
                {filteredRegistrations.map((reg) => {
                  const regRecords = records.filter((r) => r.registrationId === reg.id && r.status === 'PRESENT');
                  const attendedCount = regRecords.length;
                  const pct = blocks.length > 0 ? Math.round((attendedCount / blocks.length) * 100) : 0;

                  return (
                    <tr key={reg.id} className="hover:bg-tint transition-colors">
                      <td className="py-2.5 px-3 font-medium text-ink">
                        <div>{reg.attendeeName}</div>
                        {reg.teamName && (
                          <div className="text-[13px] text-brand">Team: {reg.teamName}</div>
                        )}
                        <div className="text-[13px] font-mono text-soft">{reg.bookingId}</div>
                      </td>

                      <td className="py-2.5 px-3">
                        <span className="text-ink">{reg.ticketName}</span>
                      </td>

                      <td className="py-2.5 px-3">
                        <Badge status={reg.physicalStatus} />
                      </td>

                      {/* Block Columns */}
                      {blocks.map((b) => {
                        const isPresent = records.some(
                          (r) => r.attendanceBlockId === b.id && r.registrationId === reg.id && r.status === 'PRESENT'
                        );

                        return (
                          <td key={b.id} className="py-2.5 px-3 text-center">
                            {isPresent ? (
                              <span className="inline-flex items-center gap-1 text-[13px] text-brand font-medium">
                                <CheckCircle2 className="w-3.5 h-3.5" /> Present
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 text-[13px] text-soft">
                                <XCircle className="w-3.5 h-3.5" /> Absent
                              </span>
                            )}
                          </td>
                        );
                      })}

                      <td className="py-2.5 px-3 text-right font-mono font-semibold">
                        <span
                          className={
                            pct >= 75 ? 'text-brand' : pct >= 50 ? 'text-warn' : 'text-soft'
                          }
                        >
                          {attendedCount}/{blocks.length} ({pct}%)
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 3: DYNAMIC ATTENDANCE BLOCKS MANAGER */}
      {subTab === 'blocks' && (
        <div className="bg-white border border-line rounded-xl p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-sm font-semibold text-ink">Dynamic Session Blocks</h3>
              <p className="text-[13px] text-soft">
                Activate blocks to direct incoming scans into the corresponding session checkpoint.
              </p>
            </div>
            {canManageSessions && (
              <button
                onClick={() => setShowAddBlockModal(true)}
                className="flex items-center gap-1 px-3 py-1.5 text-sm text-brand bg-brand-soft border border-brand-line rounded hover:bg-brand-soft"
              >
                <Plus className="w-3.5 h-3.5" /> Add Block
              </button>
            )}
          </div>

          <div className="space-y-3">
            {blocks.map((b) => (
              <div
                key={b.id}
                className={`p-4 rounded-xl border flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 ${
                  b.isActive
                    ? 'bg-brand-soft border-brand-line'
                    : b.isClosed
                    ? 'bg-wash border-line opacity-70'
                    : 'bg-wash border-line'
                }`}
              >
                <div>
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-mono font-bold text-soft">#{b.order}</span>
                    <h4 className="text-sm font-semibold text-ink">{b.title}</h4>
                    {b.isActive && (
                      <span className="px-1.5 py-0.2 text-[13px] font-semibold text-brand bg-brand-soft rounded border border-brand-line">
                        ACTIVE SESSION
                      </span>
                    )}
                    {b.isClosed && (
                      <span className="px-1.5 py-0.2 text-[13px] font-semibold text-soft bg-tint rounded">
                        CLOSED
                      </span>
                    )}
                  </div>
                  <p className="text-[13px] text-soft mt-1">
                    Timing: {b.startTime} - {b.endTime} • Total Verified Present: {b.totalPresent}
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  {canManageSessions && !b.isActive && (
                    <button
                      onClick={() => handleActivateBlock(b.id)}
                      className="flex items-center gap-1 px-2.5 py-1 text-sm font-medium text-brand bg-brand-soft border border-brand-line rounded hover:bg-brand-soft"
                    >
                      <Play className="w-3 h-3" /> Set Active
                    </button>
                  )}
                  {canManageSessions && b.isActive && (
                    <button
                      onClick={() => handleCloseBlock(b.id)}
                      className="flex items-center gap-1 px-2.5 py-1 text-sm font-medium text-ink bg-tint hover:bg-line rounded"
                    >
                      Close Block
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB 4: AUDIT TRAIL LOGS */}
      {subTab === 'audit' && fullAccess && (
        <div className="bg-white border border-line rounded-xl p-5 space-y-3">
          <div className="flex items-center justify-between pb-2 border-b border-line">
            <div>
              <h3 className="text-sm font-semibold text-ink">Immutable Operations Audit Trail</h3>
              <p className="text-[13px] text-soft">
                Every scan, manual change, session switch and certificate action is recorded here.
              </p>
            </div>
            <span className="text-sm font-mono text-soft">{auditLogs.length} Records</span>
          </div>

          <div className="space-y-2 max-h-96 overflow-y-auto">
            {auditLogs.map((log) => (
              <div
                key={log.id}
                className="p-3 bg-wash border border-line rounded-xl text-sm flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2"
              >
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-[13px] text-brand font-semibold">
                      [{log.actionType}]
                    </span>
                    <span className="text-ink font-medium">{log.attendeeName || log.blockTitle || 'Event Level'}</span>
                  </div>
                  <p className="text-[13px] text-soft mt-0.5">
                    {log.reason} {log.details ? `— ${log.details}` : ''}
                  </p>
                  <p className="text-[13px] text-soft mt-0.5 font-mono">
                    Actor: {log.actorName} ({log.actorRole}) • Source: {log.source}
                  </p>
                </div>
                <span className="text-[13px] font-mono text-soft shrink-0">
                  {formatDateTime(log.timestamp)}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* CREATE BLOCK MODAL */}
      <Modal
        isOpen={showAddBlockModal}
        onClose={() => setShowAddBlockModal(false)}
        title="Add Dynamic Attendance Block"
        subtitle="Define a new trackable session checkpoint"
        maxWidth="md"
      >
        <form onSubmit={handleCreateBlockSubmit} className="space-y-4 text-sm">
          <div>
            <label className="block text-ink mb-1">Block Title *</label>
            <input
              type="text"
              required
              placeholder="e.g. Afternoon Keynote & Fireside"
              value={newBlockTitle}
              onChange={(e) => setNewBlockTitle(e.target.value)}
              className="w-full px-3 py-2 bg-wash border border-line rounded-xl text-ink"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-ink mb-1">Start Time</label>
              <input
                type="text"
                value={newBlockStart}
                onChange={(e) => setNewBlockStart(e.target.value)}
                className="w-full px-3 py-2 bg-wash border border-line rounded-xl text-ink"
              />
            </div>
            <div>
              <label className="block text-ink mb-1">End Time</label>
              <input
                type="text"
                value={newBlockEnd}
                onChange={(e) => setNewBlockEnd(e.target.value)}
                className="w-full px-3 py-2 bg-wash border border-line rounded-xl text-ink"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setShowAddBlockModal(false)}
              className="px-3 py-1.5 text-sm text-soft bg-tint rounded"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-4 py-1.5 text-sm font-semibold text-white bg-brand hover:bg-brand-deep rounded"
            >
              Save Block
            </button>
          </div>
        </form>
      </Modal>

      {/* MASS ATTENDANCE MODAL */}
      <Modal
        isOpen={showMassModal}
        onClose={() => setShowMassModal(false)}
        title="Execute Mass Attendance"
        subtitle={`Session Target: ${activeBlock?.title || 'Active Block'}`}
        maxWidth="md"
      >
        <form onSubmit={handleMassAttendanceSubmit} className="space-y-4 text-sm">
          <div className="p-3 bg-warn-soft border border-warn-line rounded-xl text-warn">
            <p className="font-semibold text-sm">Audit Protection Warning</p>
            <p className="text-[13px] text-warn mt-0.5">
              Bulk actions require a verifiable justification reason and are permanently preserved in the event audit trail.
            </p>
          </div>

          <div>
            <label className="block text-ink mb-1">Action Type</label>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setMassAction('MARK_PRESENT')}
                className={`p-2 rounded border text-center ${
                  massAction === 'MARK_PRESENT'
                    ? 'bg-brand-soft border-brand-line text-brand'
                    : 'bg-wash border-line text-soft'
                }`}
              >
                Mark Filtered Present
              </button>
              {fullAccess && (
                <button
                  type="button"
                  onClick={() => setMassAction('UNMARK')}
                  className={`p-2 rounded border text-center ${
                    massAction === 'UNMARK'
                      ? 'bg-bad-soft border-bad-line text-bad'
                      : 'bg-wash border-line text-soft'
                  }`}
                >
                  Unmark Filtered
                </button>
              )}
            </div>
          </div>

          <div>
            <label className="block text-ink mb-1">Target Department Filter</label>
            <select
              value={massFilterDept}
              onChange={(e) => setMassFilterDept(e.target.value)}
              className="w-full px-3 py-2 bg-wash border border-line rounded-xl text-ink"
            >
              <option value="ALL">All Approved Attendees</option>
              {departments.map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-ink mb-1">Audit Justification Reason *</label>
            <textarea
              rows={2}
              required
              value={massReason}
              onChange={(e) => setMassReason(e.target.value)}
              className="w-full px-3 py-2 bg-wash border border-line rounded-xl text-ink"
              placeholder="e.g. Auditorium roll call completed by floor managers."
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setShowMassModal(false)}
              className="px-3 py-1.5 text-sm text-soft bg-tint rounded"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-4 py-1.5 text-sm font-semibold text-white bg-brand hover:bg-brand-deep rounded"
            >
              Confirm & Execute
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
