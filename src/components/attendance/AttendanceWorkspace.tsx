import React, { useState, useEffect } from 'react';
import { AlertTriangle, CheckCircle2, Plus, RefreshCw, XCircle } from 'lucide-react';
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
import { Tabs } from '../common/Tabs';
import { shortTime } from '../../utils/eventLook';
import { formatDateTime, sentenceCase } from '../../utils/formatters';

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

  // Scanning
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
  const [massReason, setMassReason] = useState<string>('Roll call');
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
      alert(`Session not started: ${describeFirestoreError(err)}`);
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
      alert(`Session not ended: ${describeFirestoreError(err)}`);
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
      alert(`Session not added: ${describeFirestoreError(err)}`);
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
      alert(`Group not marked: ${describeFirestoreError(err)}`);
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

  const inVenue = registrations.filter(
    (r) => r.physicalStatus === 'CHECKED_IN' || r.physicalStatus === 'RE_ENTERED'
  ).length;
  const steppedOut = registrations.filter((r) => r.physicalStatus === 'CHECKED_OUT').length;
  const scan = lastScanResult;
  const scanTone = scan?.isDuplicate
    ? { panel: 'bg-warn-soft text-warn', Icon: AlertTriangle, title: 'Already scanned' }
    : scan?.success
      ? { panel: 'bg-good-soft text-good', Icon: CheckCircle2, title: 'Scan accepted' }
      : { panel: 'bg-bad-soft text-bad', Icon: XCircle, title: 'Scan not accepted' };

  return (
    <div className="space-y-5">
      {loadError && (
        <p role="alert" className="p-3 bg-bad-soft rounded-[10px] text-bad">
          Attendance could not be loaded. {loadError}
        </p>
      )}

      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-lg font-semibold break-words">
            {activeBlock ? activeBlock.title : loading && blocks.length === 0 ? 'Loading sessions...' : 'No session is running'}
          </h2>
          <p className="text-soft">
            {activeBlock
              ? `${shortTime(activeBlock.startTime)} to ${shortTime(activeBlock.endTime)}, ${activeBlock.totalPresent} present`
              : 'Scans check people in at the door only.'}
          </p>
          <p className="text-soft">
            {inVenue} in the venue{steppedOut > 0 && `, ${steppedOut} stepped out`}
          </p>
        </div>
        <button onClick={loadData} aria-label="Refresh" title="Refresh" className="btn btn-quiet shrink-0 px-3">
          <RefreshCw className={`w-5 h-5 ${loading ? 'animate-spin' : ''}`} />
        </button>
      </div>

      <Tabs
        active={subTab}
        onChange={setSubTab}
        tabs={[
          { id: 'live' as const, label: 'Scan' },
          { id: 'matrix' as const, label: 'Attendance' },
          { id: 'blocks' as const, label: 'Sessions', count: blocks.length },
          ...(fullAccess ? [{ id: 'audit' as const, label: 'History', count: auditLogs.length }] : []),
        ]}
      />

      {subTab === 'live' && (
        <div className="space-y-8">
          <div className="max-w-xl space-y-4">
            <div role="group" aria-label="What a scan does" className="grid grid-cols-3 p-1 bg-tint rounded-[10px]">
              {(
                [
                  { mode: 'AUTO', label: 'Check in' },
                  { mode: 'CHECK_OUT', label: 'Check out' },
                  { mode: 'RE_ENTRY', label: 'Re-entry' },
                ] as const
              ).map(({ mode, label }) => (
                <button
                  key={mode}
                  type="button"
                  aria-pressed={scanMode === mode}
                  onClick={() => setScanMode(mode)}
                  className={`min-h-11 rounded-[8px] font-semibold transition-colors ${
                    scanMode === mode ? 'bg-white text-ink shadow-sm' : 'text-soft hover:text-ink'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            {/* Above the camera and pinned, so it is in view while someone keeps scanning on a phone. */}
            {scan && (
              <div role="status" className={`sticky top-16 z-10 page-in p-4 rounded-[10px] flex items-start gap-3 ${scanTone.panel}`}>
                <scanTone.Icon className="w-6 h-6 shrink-0 mt-0.5" />
                <div className="min-w-0 flex-1">
                  <p className="text-lg font-semibold">{scanTone.title}</p>
                  <p className="break-words">{scan.message}</p>
                  {scan.duplicateScanDetails && (
                    <p className="mt-2 text-sm">
                      First scanned {formatDateTime(scan.duplicateScanDetails.scannedAt)} by{' '}
                      {scan.duplicateScanDetails.scannerName}, for {scan.duplicateScanDetails.blockTitle}.
                    </p>
                  )}
                  {scan.registration && (
                    <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-ink">
                      <span>
                        <span className="font-semibold">{scan.registration.attendeeName}</span>, {scan.registration.ticketName}
                      </span>
                      <span className="text-sm">{sentenceCase(scan.registration.physicalStatus)}</span>
                    </div>
                  )}
                </div>
              </div>
            )}

            <CameraScanner onScan={handleExecuteScan} />

            <div>
              <label htmlFor="scan-input" className="block font-medium mb-1">
                Or type a booking ID
              </label>
              <div className="flex gap-2">
                <input
                  id="scan-input"
                  type="text"
                  value={scanInput}
                  onChange={(e) => setScanInput(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && handleExecuteScan()}
                  placeholder="BK-7KQ2M9XA"
                  autoComplete="off"
                  className="field"
                />
                <button
                  onClick={() => handleExecuteScan()}
                  disabled={isScanning || !scanInput.trim()}
                  className="btn btn-primary shrink-0"
                >
                  {isScanning ? 'Checking...' : 'Submit'}
                </button>
              </div>
              <p className="mt-1 text-sm text-soft">A handheld scanner types here too.</p>
            </div>
          </div>

          {registrations.length > 0 && (
            <section>
              <h3 className="font-semibold">Quick check-in</h3>
              <ul className="mt-2 divide-y divide-line border-y border-line">
                {registrations.slice(0, 4).map((reg) => (
                  <li key={reg.id} className="py-3 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="truncate">{reg.attendeeName}</p>
                      <p className="text-sm text-soft">{reg.bookingId}</p>
                    </div>
                    <button
                      onClick={() => handleExecuteScan(reg.qrPayload || reg.bookingId)}
                      disabled={isScanning}
                      aria-label={`Scan ${reg.attendeeName} by hand`}
                      className="btn btn-soft shrink-0"
                    >
                      {scanMode === 'CHECK_OUT' ? 'Check out' : scanMode === 'RE_ENTRY' ? 'Re-enter' : 'Check in'}
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {dropOff && dropOff.blockStats.length > 0 && (
            <section>
              <h3 className="font-semibold">Turnout by session</h3>
              {dropOff.checkedInCount > 0 && (
                <p className="text-soft">
                  {dropOff.overallRetentionPct}% of the people who checked in were at the last session.
                </p>
              )}
              <ul className="mt-2 divide-y divide-line border-y border-line">
                {dropOff.blockStats.map((bs) => (
                  <li key={bs.blockId} className="py-3">
                    <div className="flex items-baseline justify-between gap-3">
                      <span className="min-w-0 break-words">{bs.title}</span>
                      <span className="shrink-0 tabular-nums">
                        <span className="font-semibold">{bs.presentCount}</span>{' '}
                        <span className="text-soft">present, {bs.retentionFromPreviousPct}%</span>
                      </span>
                    </div>
                    <div className="mt-2 h-1.5 bg-tint rounded-full overflow-hidden">
                      <div
                        className="h-full bg-brand rounded-full transition-[width] duration-500"
                        style={{ width: `${Math.min(100, bs.retentionFromPreviousPct)}%` }}
                      />
                    </div>
                    {bs.dropOffFromPreviousCount > 0 && <p className="mt-1 text-sm text-soft">{bs.dropOffSummary}</p>}
                  </li>
                ))}
              </ul>
            </section>
          )}

          {fullAccess && auditLogs.length > 0 && (
            <section>
              <h3 className="font-semibold">Latest activity</h3>
              <ul className="mt-2 divide-y divide-line border-y border-line">
                {auditLogs.slice(0, 6).map((log) => (
                  <li key={log.id} className="py-3 flex items-baseline justify-between gap-3">
                    <div className="min-w-0">
                      <p className="break-words">{log.attendeeName || log.reason}</p>
                      <p className="text-sm text-soft">
                        {sentenceCase(log.actionType)}, by {log.actorName}
                      </p>
                    </div>
                    <span className="text-sm text-soft shrink-0">{formatDateTime(log.timestamp)}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      )}

      {subTab === 'matrix' && (
        <div className="space-y-4">
          <div className="flex flex-wrap gap-2">
            <input
              type="search"
              aria-label="Search attendees"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Name, booking ID or team"
              className="field sm:flex-1"
            />
            <select
              aria-label="Department"
              value={deptFilter}
              onChange={(e) => setDeptFilter(e.target.value)}
              className="field flex-1 sm:flex-none sm:w-auto"
            >
              <option value="ALL">All departments</option>
              {departments.map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </select>
            {activeBlock && canMassMark && (
              <button onClick={() => setShowMassModal(true)} className="btn btn-quiet">
                Mark a group
              </button>
            )}
          </div>

          {filteredRegistrations.length === 0 ? (
            <p className="py-10 text-center text-soft">
              {registrations.length === 0 ? 'Nobody has registered yet.' : 'Nobody matches that search.'}
            </p>
          ) : (
            <div className="overflow-x-auto -mx-4 px-4 sm:mx-0 sm:px-0">
              <table className="w-full text-left border-y border-line">
                <thead className="text-sm text-soft">
                  <tr>
                    <th className="py-2.5 pr-4 font-medium">Name</th>
                    <th className="py-2.5 pr-4 font-medium">Venue</th>
                    {blocks.map((b) => (
                      <th key={b.id} className="py-2.5 pr-4 font-medium min-w-28 align-top">
                        {b.title}
                      </th>
                    ))}
                    <th className="py-2.5 font-medium text-right">Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line border-t border-line">
                  {filteredRegistrations.map((reg) => {
                    const attendedCount = records.filter(
                      (r) => r.registrationId === reg.id && r.status === 'PRESENT'
                    ).length;
                    const pct = blocks.length > 0 ? Math.round((attendedCount / blocks.length) * 100) : 0;

                    return (
                      <tr key={reg.id}>
                        <td className="py-3 pr-4 min-w-40">
                          <p className="font-semibold">{reg.attendeeName}</p>
                          <p className="text-sm text-soft">{reg.bookingId}</p>
                          <p className="text-sm text-soft">
                            {reg.ticketName}
                            {reg.teamName && `, team ${reg.teamName}`}
                          </p>
                        </td>
                        <td className="py-3 pr-4">
                          <Badge status={reg.physicalStatus} />
                        </td>
                        {blocks.map((b) => {
                          const isPresent = records.some(
                            (r) => r.attendanceBlockId === b.id && r.registrationId === reg.id && r.status === 'PRESENT'
                          );
                          return (
                            <td key={b.id} className={`py-3 pr-4 ${isPresent ? 'text-good font-semibold' : 'text-soft'}`}>
                              {isPresent ? 'Present' : 'Absent'}
                            </td>
                          );
                        })}
                        <td className="py-3 text-right whitespace-nowrap tabular-nums">
                          {attendedCount} of {blocks.length} <span className="text-soft">({pct}%)</span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {subTab === 'blocks' && (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <p className="text-soft">Start a session, and every scan marks people present in it.</p>
            {canManageSessions && (
              <button onClick={() => setShowAddBlockModal(true)} className="btn btn-primary shrink-0">
                <Plus className="w-4 h-4" /> Add session
              </button>
            )}
          </div>

          <ul className="divide-y divide-line border-y border-line">
            {blocks.map((b) => (
              <li key={b.id} className="py-4 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <h3 className={`font-semibold break-words ${b.isClosed ? 'text-soft' : ''}`}>{b.title}</h3>
                  <p className="text-soft">
                    {shortTime(b.startTime)} to {shortTime(b.endTime)}, {b.totalPresent} present
                  </p>
                  {b.isActive && <p className="text-sm font-semibold text-good">Running now</p>}
                  {b.isClosed && <p className="text-sm text-soft">Ended</p>}
                </div>
                {canManageSessions &&
                  (b.isActive ? (
                    <button onClick={() => handleCloseBlock(b.id)} className="btn btn-quiet shrink-0">
                      End
                    </button>
                  ) : (
                    <button onClick={() => handleActivateBlock(b.id)} className="btn btn-soft shrink-0">
                      Start
                    </button>
                  ))}
              </li>
            ))}
          </ul>
        </div>
      )}

      {subTab === 'audit' && fullAccess && (
        <div>
          <p className="text-soft">Every scan, manual change, session change and certificate action is recorded here.</p>
          <ul className="mt-4 divide-y divide-line border-y border-line">
            {auditLogs.map((log) => (
              <li key={log.id} className="py-3 flex flex-col sm:flex-row sm:items-baseline justify-between gap-x-4">
                <div className="min-w-0">
                  <p className="break-words">
                    <span className="font-semibold">{sentenceCase(log.actionType)}</span>:{' '}
                    {log.attendeeName || log.blockTitle || 'whole event'}
                  </p>
                  <p className="text-sm text-soft break-words">
                    {log.reason}
                    {log.details && ` (${log.details})`}
                  </p>
                  <p className="text-sm text-soft">
                    {log.actorName}, {sentenceCase(log.actorRole).toLowerCase()}, using {sentenceCase(log.source).toLowerCase()}
                  </p>
                </div>
                <span className="text-sm text-soft shrink-0">{formatDateTime(log.timestamp)}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      <Modal
        isOpen={showAddBlockModal}
        onClose={() => setShowAddBlockModal(false)}
        title="Add a session"
        maxWidth="md"
      >
        <form onSubmit={handleCreateBlockSubmit} className="space-y-4">
          <label className="block">
            <span className="block font-medium mb-1">Name</span>
            <input
              type="text"
              required
              placeholder="Afternoon talk"
              value={newBlockTitle}
              onChange={(e) => setNewBlockTitle(e.target.value)}
              className="field"
            />
          </label>
          <div className="grid grid-cols-2 gap-3">
            <label className="block">
              <span className="block font-medium mb-1">Starts</span>
              <input type="text" value={newBlockStart} onChange={(e) => setNewBlockStart(e.target.value)} className="field" />
            </label>
            <label className="block">
              <span className="block font-medium mb-1">Ends</span>
              <input type="text" value={newBlockEnd} onChange={(e) => setNewBlockEnd(e.target.value)} className="field" />
            </label>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setShowAddBlockModal(false)} className="btn btn-quiet">
              Cancel
            </button>
            <button type="submit" className="btn btn-primary">
              Add session
            </button>
          </div>
        </form>
      </Modal>

      <Modal
        isOpen={showMassModal}
        onClose={() => setShowMassModal(false)}
        title="Mark a group"
        subtitle={activeBlock?.title}
        maxWidth="md"
      >
        <form onSubmit={handleMassAttendanceSubmit} className="space-y-4">
          <fieldset>
            <legend className="font-medium">Mark them as</legend>
            <label className="flex items-center gap-3 min-h-11 cursor-pointer">
              <input
                type="radio"
                name="mass-action"
                checked={massAction === 'MARK_PRESENT'}
                onChange={() => setMassAction('MARK_PRESENT')}
                className="w-5 h-5 accent-brand"
              />
              Present
            </label>
            {fullAccess && (
              <label className="flex items-center gap-3 min-h-11 cursor-pointer">
                <input
                  type="radio"
                  name="mass-action"
                  checked={massAction === 'UNMARK'}
                  onChange={() => setMassAction('UNMARK')}
                  className="w-5 h-5 accent-brand"
                />
                Not present
              </label>
            )}
          </fieldset>

          <label className="block">
            <span className="block font-medium mb-1">Who</span>
            <select value={massFilterDept} onChange={(e) => setMassFilterDept(e.target.value)} className="field">
              <option value="ALL">Everyone approved</option>
              {departments.map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </select>
          </label>

          <label className="block">
            <span className="block font-medium mb-1">Reason</span>
            <textarea
              rows={2}
              required
              value={massReason}
              onChange={(e) => setMassReason(e.target.value)}
              className="field"
            />
            <span className="block mt-1 text-sm text-soft">Saved in the event's history with your name.</span>
          </label>

          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setShowMassModal(false)} className="btn btn-quiet">
              Cancel
            </button>
            <button type="submit" className="btn btn-primary">
              Apply
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
