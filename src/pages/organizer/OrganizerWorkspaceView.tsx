import React, { useState, useEffect } from 'react';
import {
  Layers,
  Calendar,
  Users,
  QrCode,
  Award,
  Download,
  Shield,
  Settings,
  Plus,
  Copy,
  Pencil,
  ChevronDown,
  CheckCircle2,
  XCircle,
  Clock,
  ArrowUpRight,
  TrendingUp,
  FileSpreadsheet,
  Trash2,
  Sparkles,
  IndianRupee,
} from 'lucide-react';
import {
  EventItem,
  Registration,
  CertificateRecord,
  EventStaff,
  AttendanceBlock,
  AttendanceRecord,
} from '../../types';
import {
  fetchManagedEvents,
  duplicateEvent,
  changeEventStatus,
} from '../../services/eventService';
import {
  fetchRegistrationsForEvent,
  updateRegistrationStatus,
  promoteWaitlistedRegistration,
  describeBookingError,
} from '../../services/bookingService';
import {
  fetchCertificatesForEvent,
  calculateEligibility,
  issueCertificate,
} from '../../services/certificateService';
import { fetchStaffForEvent, assignStaffMember, removeStaffMember } from '../../services/staffService';
import {
  exportAttendeesCsv,
  exportSessionAttendanceMatrixCsv,
  exportCertificatesCsv,
  exportAuditLogsCsv,
} from '../../services/exportService';
import {
  fetchBlocksForEvent,
  fetchRecordsForEvent,
  fetchAuditLogsForEvent,
} from '../../services/attendanceService';
import { describeFirestoreError } from '../../services/firestoreUtils';
import { isUnpaid, PAYMENT_LABELS } from '../../services/paymentService';
import { PaymentsPanel } from '../../components/payments/PaymentsPanel';
import { AttendanceWorkspace } from '../../components/attendance/AttendanceWorkspace';
import { EventEditModal } from '../../components/events/EventEditModal';
import { describeCertificateRule } from '../../components/events/CertificateFields';
import { Badge } from '../../components/common/Badge';
import { Modal } from '../../components/common/Modal';
import { useAuth } from '../../context/AuthContext';
import { generateCertificatePDF } from '../../utils/certificatePdf';
import { formatDate, formatCurrency, formatDateTime } from '../../utils/formatters';
import confetti from 'canvas-confetti';

interface OrganizerWorkspaceViewProps {
  onOpenCreateWizard: () => void;
}

export const OrganizerWorkspaceView: React.FC<OrganizerWorkspaceViewProps> = ({
  onOpenCreateWizard,
}) => {
  const { currentUser, currentOrg } = useAuth();
  const [events, setEvents] = useState<EventItem[]>([]);
  const [selectedEventId, setSelectedEventId] = useState<string>('');
  const [activeTab, setActiveTab] = useState<
    'overview' | 'attendance' | 'attendees' | 'payments' | 'certificates' | 'staff' | 'exports' | 'settings'
  >('overview');

  // Event related states
  const [registrations, setRegistrations] = useState<Registration[]>([]);
  const [certificates, setCertificates] = useState<CertificateRecord[]>([]);
  const [staff, setStaff] = useState<EventStaff[]>([]);
  const [blocks, setBlocks] = useState<AttendanceBlock[]>([]);
  const [records, setRecords] = useState<AttendanceRecord[]>([]);
  /** Registration ids that meet the event's own certificate rule. */
  const [eligibleIds, setEligibleIds] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState<boolean>(true);
  const [loadError, setLoadError] = useState<string>('');

  // Modals
  const [newStaffEmail, setNewStaffEmail] = useState('');
  const [newStaffName, setNewStaffName] = useState('');
  const [newStaffRole, setNewStaffRole] = useState<'CHECK_IN_STAFF' | 'ATTENDANCE_MANAGER'>('CHECK_IN_STAFF');
  const [showAddStaffModal, setShowAddStaffModal] = useState(false);

  const [showEditModal, setShowEditModal] = useState(false);

  // Attendees search & filter
  const [attendeeSearch, setAttendeeSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');

  const loadAll = async (targetId?: string) => {
    if (!currentUser) return;
    setLoading(true);
    setLoadError('');
    try {
      const allEvts = await fetchManagedEvents(currentUser);
      setEvents(allEvts);

      const activeId = targetId || selectedEventId || allEvts[0]?.id;
      setSelectedEventId(activeId);

      if (activeId) {
        const [regs, certs, stf, blks, recs] = await Promise.all([
          fetchRegistrationsForEvent(activeId),
          fetchCertificatesForEvent(activeId),
          fetchStaffForEvent(activeId),
          fetchBlocksForEvent(activeId),
          fetchRecordsForEvent(activeId),
        ]);

        setRegistrations(regs);
        setCertificates(certs);
        setStaff(stf);
        setBlocks(blks);
        setRecords(recs);

        const activeEvent = allEvts.find((evt) => evt.id === activeId);
        const results = activeEvent
          ? await Promise.all(regs.map((r) => calculateEligibility(activeEvent, r, blks, recs)))
          : [];
        setEligibleIds(new Set(regs.filter((_, i) => results[i].isEligible).map((r) => r.id)));
      }
    } catch (e) {
      console.error(e);
      setLoadError(describeFirestoreError(e));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAll();
  }, []);

  const currentEvent = events.find((e) => e.id === selectedEventId) || events[0];

  const handleDuplicate = async () => {
    if (!currentEvent) return;
    try {
      const cloned = await duplicateEvent(currentEvent, currentUser?.id || '');
      await loadAll(cloned.id);
    } catch (e) {
      console.error(e);
      alert(`Event not duplicated: ${describeFirestoreError(e)}`);
    }
  };

  const handleStatusChange = async (newStatus: any) => {
    if (!currentEvent) return;
    try {
      await changeEventStatus(currentEvent.id, newStatus);
    } catch (e) {
      console.error(e);
      alert(`Status not changed: ${describeFirestoreError(e)}`);
    }
    await loadAll();
  };

  const reviewRegistration = async (regId: string, status: 'APPROVED' | 'REJECTED', reason?: string) => {
    try {
      await updateRegistrationStatus(regId, status, reason);
    } catch (e) {
      console.error(e);
      alert(`Registration not changed: ${describeBookingError(e)}`);
    }
    await loadAll();
  };

  const handleApproveRegistration = (regId: string) => reviewRegistration(regId, 'APPROVED');

  const handleRejectRegistration = async (regId: string) => {
    const reason = prompt('Please specify rejection cause:');
    if (reason) await reviewRegistration(regId, 'REJECTED', reason);
  };

  const handlePromoteWaitlist = async () => {
    if (!currentEvent) return;
    try {
      const promoted = await promoteWaitlistedRegistration(currentEvent.id);
      alert(
        !promoted
          ? 'No waitlisted registrations found.'
          : promoted.paymentDue
            ? `${promoted.attendeeName} now has a seat held for 24 hours. Tell them to pay from My Passes.`
            : `Promoted ${promoted.attendeeName} to APPROVED!`
      );
    } catch (e) {
      console.error(e);
      alert(`Nobody promoted: ${describeBookingError(e)}`);
    }
    await loadAll();
  };

  const handleIssueCertForReg = async (reg: Registration) => {
    if (!currentEvent) return;
    const actor = {
      id: currentUser?.id || '',
      name: currentUser?.name || '',
      role: 'ORGANIZER',
    };
    try {
      const cert = await issueCertificate(currentEvent, reg, actor);
      confetti({ particleCount: 60, spread: 60 });
      await loadAll();
      await generateCertificatePDF(cert);
    } catch (err) {
      console.error(err);
      alert(`Certificate not issued: ${describeFirestoreError(err)}`);
    }
  };

  const handleAddStaffSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentEvent || !newStaffEmail) return;
    try {
      await assignStaffMember(currentEvent.id, newStaffEmail, newStaffName || newStaffEmail.split('@')[0], newStaffRole);
    } catch (err) {
      console.error(err);
      alert(`Staff not assigned: ${describeFirestoreError(err)}`);
      return;
    }
    setShowAddStaffModal(false);
    setNewStaffEmail('');
    setNewStaffName('');
    await loadAll();
  };

  const handleRemoveStaff = async (staffId: string) => {
    try {
      await removeStaffMember(staffId);
    } catch (err) {
      console.error(err);
      alert(`Staff not removed: ${describeFirestoreError(err)}`);
      return;
    }
    await loadAll();
  };

  // Funnel analytics calculation
  // Rejected, cancelled and waitlisted people do not hold a seat.
  const totalRegistered = registrations.filter((r) => r.status === 'APPROVED' || r.status === 'PENDING').length;
  const totalCheckedIn = registrations.filter((r) => r.physicalStatus !== 'NOT_CHECKED_IN').length;
  const attendedIds = new Set(records.filter((r) => r.status === 'PRESENT').map((r) => r.registrationId));
  const attendedCount = registrations.filter((r) => attendedIds.has(r.id)).length;
  const pctOfRegistered = (count: number) => (totalRegistered ? Math.round((count / totalRegistered) * 100) : 0);
  const certsIssuedCount = certificates.filter((c) => c.status === 'VALID').length;

  const filteredRegistrations = registrations.filter((r) => {
    const matchesQuery =
      r.attendeeName.toLowerCase().includes(attendeeSearch.toLowerCase()) ||
      r.attendeeEmail.toLowerCase().includes(attendeeSearch.toLowerCase()) ||
      r.bookingId.toLowerCase().includes(attendeeSearch.toLowerCase()) ||
      (r.teamName && r.teamName.toLowerCase().includes(attendeeSearch.toLowerCase()));

    const matchesStatus = statusFilter === 'ALL' || r.status === statusFilter;
    return matchesQuery && matchesStatus;
  });

  return (
    <div className="max-w-7xl mx-auto py-6 px-4 sm:px-6 lg:px-8 space-y-6">
      {/* Top Event Selector & Actions Bar */}
      <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-4 pb-4 border-b border-slate-800">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-emerald-500/10 border border-emerald-500/30 flex items-center justify-center text-emerald-400 font-bold">
            <Layers className="w-5 h-5" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <select
                value={selectedEventId}
                onChange={(e) => {
                  setSelectedEventId(e.target.value);
                  loadAll(e.target.value);
                }}
                className="text-base font-bold text-white bg-slate-900 border border-slate-800 rounded-lg px-2.5 py-1 focus:outline-none focus:border-emerald-500"
              >
                {events.map((evt) => (
                  <option key={evt.id} value={evt.id}>
                    {evt.name}
                  </option>
                ))}
              </select>
              {currentEvent && <Badge status={currentEvent.publishedStatus} />}
            </div>
            <p className="text-xs text-slate-400 mt-0.5">
              {currentOrg?.name || 'Operations Workspace'} • {formatDate(currentEvent?.date)} • {currentEvent?.venue}
            </p>
          </div>
        </div>

        {/* Action buttons */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => setShowEditModal(true)}
            disabled={!currentEvent || loading}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-300 hover:text-white bg-slate-900 border border-slate-800 rounded-lg transition-colors disabled:opacity-40"
          >
            <Pencil className="w-3.5 h-3.5 text-slate-400" />
            Edit
          </button>

          <button
            onClick={handleDuplicate}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-300 hover:text-white bg-slate-900 border border-slate-800 rounded-lg transition-colors"
            title="Duplicate event configuration with fresh IDs"
          >
            <Copy className="w-3.5 h-3.5 text-slate-400" />
            Duplicate
          </button>

          <button
            onClick={onOpenCreateWizard}
            className="flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-slate-950 bg-emerald-400 hover:bg-emerald-300 rounded-lg transition-colors shadow-xs"
          >
            <Plus className="w-3.5 h-3.5" />
            New Event
          </button>
        </div>
      </div>

      {loadError && (
        <div className="p-3 bg-rose-950/40 border border-rose-800/60 rounded-lg text-rose-300 text-xs">
          Workspace data could not be loaded. {loadError}
        </div>
      )}
      {!loading && !loadError && !currentEvent && (
        <div className="py-16 text-center text-xs text-slate-400">You have no events yet. Create one with New Event.</div>
      )}

      {/* Main Workspace Navigation Tabs */}
      <div className="flex items-center gap-1 border-b border-slate-800 pb-2 overflow-x-auto text-xs">
        {[
          { id: 'overview', label: 'Overview & Funnel', icon: TrendingUp },
          { id: 'attendance', label: 'Live Attendance & QR', icon: QrCode },
          { id: 'attendees', label: `Attendees & Teams (${registrations.length})`, icon: Users },
          { id: 'payments', label: `Payments (${registrations.filter((r) => r.paymentStatus === 'SUBMITTED').length} to check)`, icon: IndianRupee },
          { id: 'certificates', label: `Certificates (${certificates.length})`, icon: Award },
          { id: 'staff', label: `Staff & Roles (${staff.length})`, icon: Shield },
          { id: 'exports', label: 'Data Exports', icon: FileSpreadsheet },
          { id: 'settings', label: 'Settings & Status', icon: Settings },
        ].map((t) => {
          const Icon = t.icon;
          const active = activeTab === t.id;
          return (
            <button
              key={t.id}
              onClick={() => setActiveTab(t.id as any)}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg font-medium transition-colors shrink-0 ${
                active
                  ? 'bg-slate-800 text-emerald-400 border border-slate-700'
                  : 'text-slate-400 hover:text-slate-200 hover:bg-slate-900'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {t.label}
            </button>
          );
        })}
      </div>

      {/* TAB 1: OVERVIEW & FUNNEL */}
      {activeTab === 'overview' && currentEvent && (
        <div className="space-y-6">
          {/* Key Metrics Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="p-4 bg-slate-900 border border-slate-800 rounded-xl">
              <span className="text-[10px] uppercase font-mono text-slate-500 tracking-wider">
                Total Registrations
              </span>
              <p className="text-2xl font-bold font-mono text-white mt-1">
                {totalRegistered}{' '}
                <span className="text-xs font-normal text-slate-400">/ {currentEvent.capacity}</span>
              </p>
              <p className="text-[11px] text-emerald-400 mt-1">
                {Math.round((totalRegistered / currentEvent.capacity) * 100)}% Capacity reached
              </p>
            </div>

            <div className="p-4 bg-slate-900 border border-slate-800 rounded-xl">
              <span className="text-[10px] uppercase font-mono text-slate-500 tracking-wider">
                In-Venue Check-In
              </span>
              <p className="text-2xl font-bold font-mono text-emerald-400 mt-1">
                {totalCheckedIn}
              </p>
              <p className="text-[11px] text-slate-400 mt-1">
                {totalRegistered > 0 ? Math.round((totalCheckedIn / totalRegistered) * 100) : 0}% Check-in rate
              </p>
            </div>

            <div className="p-4 bg-slate-900 border border-slate-800 rounded-xl">
              <span className="text-[10px] uppercase font-mono text-slate-500 tracking-wider">
                Attended a Session
              </span>
              <p className="text-2xl font-bold font-mono text-teal-300 mt-1">
                {attendedCount}
              </p>
              <p className="text-[11px] text-slate-400 mt-1">Attended at least one session</p>
            </div>

            <div className="p-4 bg-slate-900 border border-slate-800 rounded-xl">
              <span className="text-[10px] uppercase font-mono text-slate-500 tracking-wider">
                Confirmed Payments
              </span>
              <p className="text-2xl font-bold font-mono text-white mt-1">
                ₹{registrations.filter((r) => r.paymentStatus === 'PAID').reduce((acc, r) => acc + (r.pricePaid || 0), 0).toLocaleString('en-IN')}
              </p>
              <p className="text-[11px] text-emerald-400 mt-1">
                {registrations.filter((r) => r.paymentStatus === 'SUBMITTED').length} waiting for you to check
              </p>
            </div>
          </div>

          {/* Registration -> Attendance -> Certificate Funnel */}
          <div className="bg-slate-900 border border-slate-800 rounded-xl p-5">
            <h3 className="text-xs font-semibold text-white mb-2 flex items-center gap-2">
              <Sparkles className="w-3.5 h-3.5 text-emerald-400" />
              Operational Conversion Funnel
            </h3>
            <p className="text-[11px] text-slate-400 mb-4">
              How many registered people checked in, attended, qualified for a certificate and received one.
            </p>

            <div className="grid grid-cols-1 md:grid-cols-5 gap-3 text-center">
              {[
                { stage: '1. Registered', count: totalRegistered, color: 'text-white' },
                { stage: '2. Checked In', count: totalCheckedIn, color: 'text-emerald-400' },
                { stage: '3. Attended', count: attendedCount, color: 'text-teal-300' },
                { stage: '4. Cert Eligible', count: eligibleIds.size, color: 'text-amber-400' },
                { stage: '5. Issued', count: certsIssuedCount, color: 'text-emerald-400' },
              ].map((step, idx) => (
                <div key={idx} className="p-3 bg-slate-950 border border-slate-800 rounded-xl">
                  <span className="text-[10px] uppercase font-mono text-slate-500">{step.stage}</span>
                  <p className={`text-xl font-bold font-mono mt-1 ${step.color}`}>{step.count}</p>
                  <p className="text-[10px] text-slate-400 mt-0.5">{pctOfRegistered(step.count)}% of registered</p>
                </div>
              ))}
            </div>
          </div>

          {/* Quick Shortcuts */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="p-4 bg-slate-900 border border-slate-800 rounded-xl flex items-center justify-between">
              <div>
                <h4 className="text-xs font-semibold text-white">Live Attendance Console</h4>
                <p className="text-[11px] text-slate-400 mt-0.5">
                  Launch the scanner and session block operations
                </p>
              </div>
              <button
                onClick={() => setActiveTab('attendance')}
                className="flex items-center gap-1 px-3 py-1.5 text-xs text-emerald-400 bg-emerald-950/40 border border-emerald-800/60 rounded-lg hover:bg-emerald-900/50"
              >
                Launch Console <ArrowUpRight className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="p-4 bg-slate-900 border border-slate-800 rounded-xl flex items-center justify-between">
              <div>
                <h4 className="text-xs font-semibold text-white">Waitlist Promotion</h4>
                <p className="text-[11px] text-slate-400 mt-0.5">
                  Promote highest-priority waitlisted candidate
                </p>
              </div>
              <button
                onClick={handlePromoteWaitlist}
                className="flex items-center gap-1 px-3 py-1.5 text-xs text-amber-300 bg-amber-950/40 border border-amber-800/60 rounded-lg hover:bg-amber-900/50"
              >
                Promote #1 <ArrowUpRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: LIVE ATTENDANCE WORKSPACE */}
      {activeTab === 'attendance' && currentEvent && (
        <AttendanceWorkspace event={currentEvent} onRefreshEvent={() => loadAll()} />
      )}

      {activeTab === 'payments' && currentEvent && (
        <PaymentsPanel key={currentEvent.id} event={currentEvent} registrations={registrations} onChanged={() => loadAll()} />
      )}

      {/* TAB 3: ATTENDEES & TEAMS */}
      {activeTab === 'attendees' && currentEvent && (
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-4">
          <div className="flex flex-col sm:flex-row items-center justify-between gap-3">
            <input
              type="text"
              placeholder="Search name, booking ID, email, or team..."
              value={attendeeSearch}
              onChange={(e) => setAttendeeSearch(e.target.value)}
              className="w-full sm:w-80 px-3 py-1.5 text-xs bg-slate-950 border border-slate-800 rounded-lg text-white"
            />

            <div className="flex items-center gap-2">
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="px-2.5 py-1.5 text-xs bg-slate-950 border border-slate-800 rounded-lg text-slate-300"
              >
                <option value="ALL">All Statuses</option>
                <option value="APPROVED">Approved</option>
                <option value="PENDING">Pending Review</option>
                <option value="WAITLISTED">Waitlisted</option>
                <option value="REJECTED">Rejected</option>
              </select>

              <button
                onClick={() => exportAttendeesCsv(currentEvent, registrations)}
                className="flex items-center gap-1 px-3 py-1.5 text-xs text-emerald-400 bg-emerald-950/40 border border-emerald-800/60 rounded-lg hover:bg-emerald-900/50"
              >
                <Download className="w-3.5 h-3.5" /> Export CSV
              </button>
            </div>
          </div>

          <div className="overflow-x-auto border border-slate-800 rounded-xl">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-950 text-slate-400 uppercase font-mono text-[10px] border-b border-slate-800">
                <tr>
                  <th className="py-2.5 px-3">Participant / Team</th>
                  <th className="py-2.5 px-3">Contact</th>
                  <th className="py-2.5 px-3">Ticket</th>
                  <th className="py-2.5 px-3">Status</th>
                  <th className="py-2.5 px-3">Physical Presence</th>
                  <th className="py-2.5 px-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60 text-slate-300">
                {filteredRegistrations.map((reg) => (
                  <tr key={reg.id} className="hover:bg-slate-800/40 transition-colors">
                    <td className="py-2.5 px-3 font-medium text-white">
                      <div>{reg.attendeeName}</div>
                      {reg.teamName && (
                        <div className="text-[11px] text-emerald-400">
                          Team: {reg.teamName} ({reg.teamMembers?.length || 1} members)
                        </div>
                      )}
                      <div className="text-[10px] font-mono text-slate-500">{reg.bookingId}</div>
                    </td>

                    <td className="py-2.5 px-3">
                      <div>{reg.attendeeEmail}</div>
                      <div className="text-[10px] text-slate-500">{reg.attendeePhone}</div>
                    </td>

                    <td className="py-2.5 px-3">
                      <span>{reg.ticketName}</span>
                    </td>

                    <td className="py-2.5 px-3">
                      <Badge status={reg.status} />
                      {reg.paymentStatus && (
                        <span className="text-[10px] text-slate-400 block mt-0.5">{PAYMENT_LABELS[reg.paymentStatus]}</span>
                      )}
                      {reg.waitlistNumber && (
                        <span className="text-[10px] font-mono text-amber-400 block mt-0.5">
                          Waitlist #{reg.waitlistNumber}
                        </span>
                      )}
                    </td>

                    <td className="py-2.5 px-3">
                      <Badge status={reg.physicalStatus} />
                    </td>

                    <td className="py-2.5 px-3 text-right">
                      {reg.status === 'PENDING' && isUnpaid(reg) ? (
                        <button onClick={() => setActiveTab('payments')} className="text-[11px] text-emerald-400 hover:underline">
                          Open payment
                        </button>
                      ) : reg.status === 'PENDING' ? (
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            onClick={() => handleApproveRegistration(reg.id)}
                            className="px-2 py-1 text-[11px] bg-emerald-950 text-emerald-400 border border-emerald-800 rounded hover:bg-emerald-900"
                          >
                            Approve
                          </button>
                          <button
                            onClick={() => handleRejectRegistration(reg.id)}
                            className="px-2 py-1 text-[11px] bg-rose-950 text-rose-400 border border-rose-800 rounded hover:bg-rose-900"
                          >
                            Reject
                          </button>
                        </div>
                      ) : (
                        <span className="text-[11px] text-slate-500 font-mono">Processed</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 4: CERTIFICATES */}
      {activeTab === 'certificates' && currentEvent && (
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-4">
          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 pb-3 border-b border-slate-800">
            <div>
              <h3 className="text-xs font-semibold text-white flex items-center gap-2">
                <Award className="w-4 h-4 text-emerald-400" />
                Rule-Based Certificate Engine
              </h3>
              <p className="text-[11px] text-slate-400 mt-0.5">
                Rule: {describeCertificateRule(currentEvent.certificateSettings)}
              </p>
            </div>

            <button
              onClick={() => exportCertificatesCsv(currentEvent, certificates, registrations)}
              className="flex items-center gap-1 px-3 py-1.5 text-xs text-emerald-400 bg-emerald-950/40 border border-emerald-800/60 rounded-lg hover:bg-emerald-900/50"
            >
              <Download className="w-3.5 h-3.5" /> Export Certificates CSV
            </button>
          </div>

          <div className="overflow-x-auto border border-slate-800 rounded-xl">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-950 text-slate-400 uppercase font-mono text-[10px] border-b border-slate-800">
                <tr>
                  <th className="py-2.5 px-3">Participant</th>
                  <th className="py-2.5 px-3">Session Progress</th>
                  <th className="py-2.5 px-3">Eligibility Rule Status</th>
                  <th className="py-2.5 px-3">Certificate ID</th>
                  <th className="py-2.5 px-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60 text-slate-300">
                {registrations.map((reg) => {
                  const regRecords = records.filter(
                    (r) => r.registrationId === reg.id && r.status === 'PRESENT'
                  );
                  const count = regRecords.length;
                  const total = blocks.length;
                  const isEligible = eligibleIds.has(reg.id);
                  const issuedCert = certificates.find((c) => c.registrationId === reg.id);

                  return (
                    <tr key={reg.id} className="hover:bg-slate-800/40 transition-colors">
                      <td className="py-2.5 px-3 font-medium text-white">
                        {reg.attendeeName}
                        <div className="text-[10px] text-slate-500">{reg.attendeeEmail}</div>
                      </td>

                      <td className="py-2.5 px-3 font-mono">
                        {count} / {total} Sessions
                      </td>

                      <td className="py-2.5 px-3">
                        {isEligible ? (
                          <span className="text-[11px] font-semibold text-emerald-400 flex items-center gap-1">
                            <CheckCircle2 className="w-3.5 h-3.5" /> Eligible
                          </span>
                        ) : (
                          <span className="text-[11px] text-slate-500">Incomplete Attendance</span>
                        )}
                      </td>

                      <td className="py-2.5 px-3 font-mono text-[11px]">
                        {issuedCert ? issuedCert.certificateNumber : '—'}
                      </td>

                      <td className="py-2.5 px-3 text-right">
                        {issuedCert ? (
                          <button
                            onClick={() => generateCertificatePDF(issuedCert)}
                            className="px-2.5 py-1 text-[11px] font-medium text-slate-950 bg-emerald-400 hover:bg-emerald-300 rounded"
                          >
                            Download PDF
                          </button>
                        ) : isEligible ? (
                          <button
                            onClick={() => handleIssueCertForReg(reg)}
                            className="px-2.5 py-1 text-[11px] font-medium text-emerald-300 bg-emerald-950 border border-emerald-700 rounded hover:bg-emerald-900"
                          >
                            Generate & Issue
                          </button>
                        ) : (
                          <span className="text-[11px] text-slate-600">Pending</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 6: STAFF & ROLES */}
      {activeTab === 'staff' && currentEvent && (
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-4">
          <div className="flex items-center justify-between pb-3 border-b border-slate-800">
            <div>
              <h3 className="text-xs font-semibold text-white">Event-Scoped Staff & Permissions</h3>
              <p className="text-[11px] text-slate-400 mt-0.5">
                Volunteers sign up first, then you add them here. They get a Check-in page for this event only, after reloading the site.
              </p>
            </div>
            <button
              onClick={() => setShowAddStaffModal(true)}
              className="flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-slate-950 bg-emerald-400 hover:bg-emerald-300 rounded-lg"
            >
              <Plus className="w-3.5 h-3.5" /> Assign Staff
            </button>
          </div>

          <div className="space-y-3">
            {staff.map((s) => (
              <div
                key={s.id}
                className="p-3 bg-slate-950 border border-slate-800 rounded-xl flex items-center justify-between text-xs"
              >
                <div>
                  <h4 className="font-semibold text-white">{s.userName}</h4>
                  <p className="text-[11px] text-slate-400">{s.userEmail}</p>
                  <div className="flex flex-wrap gap-1 mt-1">
                    <span className="px-1.5 py-0.2 bg-emerald-950 text-emerald-400 border border-emerald-800 rounded text-[10px] font-mono">
                      Role: {s.role}
                    </span>
                    {s.permissions.map((p, i) => (
                      <span key={i} className="px-1.5 py-0.2 bg-slate-800 text-slate-300 rounded text-[10px]">
                        {p}
                      </span>
                    ))}
                  </div>
                </div>

                {s.role !== 'ORGANIZER' && (
                  <button
                    onClick={() => handleRemoveStaff(s.id)}
                    className="p-1.5 text-slate-500 hover:text-rose-400 rounded hover:bg-slate-800"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB 7: DATA EXPORTS */}
      {activeTab === 'exports' && currentEvent && (
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-4">
          <div>
            <h3 className="text-xs font-semibold text-white">Full Operations Data Export Suite</h3>
            <p className="text-[11px] text-slate-400 mt-0.5">
              Download this event's records as CSV files.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
            <div className="p-4 bg-slate-950 border border-slate-800 rounded-xl flex items-center justify-between">
              <div>
                <h4 className="font-semibold text-white text-xs">Registered Attendees List</h4>
                <p className="text-[11px] text-slate-400">Complete bookings, contact details, teams</p>
              </div>
              <button
                onClick={() => exportAttendeesCsv(currentEvent, registrations)}
                className="flex items-center gap-1.5 px-3 py-1.5 text-xs text-emerald-400 bg-emerald-950/40 border border-emerald-800/60 rounded-lg hover:bg-emerald-900/50"
              >
                <Download className="w-3.5 h-3.5" /> CSV
              </button>
            </div>

            <div className="p-4 bg-slate-950 border border-slate-800 rounded-xl flex items-center justify-between">
              <div>
                <h4 className="font-semibold text-white text-xs">Session Attendance Matrix</h4>
                <p className="text-[11px] text-slate-400">Block-by-block presence matrix & percentages</p>
              </div>
              <button
                onClick={() =>
                  exportSessionAttendanceMatrixCsv(currentEvent, registrations, blocks, records)
                }
                className="flex items-center gap-1.5 px-3 py-1.5 text-xs text-emerald-400 bg-emerald-950/40 border border-emerald-800/60 rounded-lg hover:bg-emerald-900/50"
              >
                <Download className="w-3.5 h-3.5" /> CSV
              </button>
            </div>

            <div className="p-4 bg-slate-950 border border-slate-800 rounded-xl flex items-center justify-between">
              <div>
                <h4 className="font-semibold text-white text-xs">Issued Certificates Record</h4>
                <p className="text-[11px] text-slate-400">Certificate IDs, verification links, criteria</p>
              </div>
              <button
                onClick={() => exportCertificatesCsv(currentEvent, certificates, registrations)}
                className="flex items-center gap-1.5 px-3 py-1.5 text-xs text-emerald-400 bg-emerald-950/40 border border-emerald-800/60 rounded-lg hover:bg-emerald-900/50"
              >
                <Download className="w-3.5 h-3.5" /> CSV
              </button>
            </div>

            <div className="p-4 bg-slate-950 border border-slate-800 rounded-xl flex items-center justify-between">
              <div>
                <h4 className="font-semibold text-white text-xs">Full Audit Log Trail</h4>
                <p className="text-[11px] text-slate-400">Every check-in, session and certificate action, in order</p>
              </div>
              <button
                onClick={async () => {
                  const logs = await fetchAuditLogsForEvent(currentEvent.id);
                  exportAuditLogsCsv(currentEvent, logs);
                }}
                className="flex items-center gap-1.5 px-3 py-1.5 text-xs text-emerald-400 bg-emerald-950/40 border border-emerald-800/60 rounded-lg hover:bg-emerald-900/50"
              >
                <Download className="w-3.5 h-3.5" /> CSV
              </button>
            </div>
          </div>
        </div>
      )}

      {/* TAB 8: SETTINGS & STATUS */}
      {activeTab === 'settings' && currentEvent && (
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-4">
          <div>
            <h3 className="text-xs font-semibold text-white">Event Lifecycle Management</h3>
            <p className="text-[11px] text-slate-400 mt-0.5">
              Transition event state across the operational lifecycle.
            </p>
          </div>

          <div className="p-4 bg-slate-950 border border-slate-800 rounded-xl space-y-3">
            <span className="text-xs font-medium text-slate-300 block">Change Lifecycle State:</span>
            <div className="flex flex-wrap gap-2">
              {(
                ['DRAFT', 'PUBLISHED', 'REGISTRATION_OPEN', 'REGISTRATION_CLOSED', 'ONGOING', 'COMPLETED', 'CANCELLED'] as const
              ).map((st) => (
                <button
                  key={st}
                  onClick={() => handleStatusChange(st)}
                  className={`px-3 py-1.5 rounded text-xs font-semibold transition-colors ${
                    currentEvent.publishedStatus === st
                      ? 'bg-emerald-400 text-slate-950 shadow-xs'
                      : 'bg-slate-900 border border-slate-800 text-slate-300 hover:text-white'
                  }`}
                >
                  {st.replace(/_/g, ' ')}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {showEditModal && currentEvent && (
        <EventEditModal
          event={currentEvent}
          sessionCount={blocks.length}
          onClose={() => setShowEditModal(false)}
          onSaved={() => loadAll(currentEvent.id)}
        />
      )}

      {/* ASSIGN STAFF MODAL */}
      <Modal
        isOpen={showAddStaffModal}
        onClose={() => setShowAddStaffModal(false)}
        title="Assign Staff Member"
        subtitle={`Event: ${currentEvent?.name}`}
        maxWidth="md"
      >
        <form onSubmit={handleAddStaffSubmit} className="space-y-4 text-xs">
          <div>
            <label className="block text-slate-300 mb-1">Staff Member Name *</label>
            <input
              type="text"
              required
              value={newStaffName}
              onChange={(e) => setNewStaffName(e.target.value)}
              placeholder="e.g. Rahul Sharma"
              className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded text-white"
            />
          </div>

          <div>
            <label className="block text-slate-300 mb-1">Email Address *</label>
            <input
              type="email"
              required
              value={newStaffEmail}
              onChange={(e) => setNewStaffEmail(e.target.value)}
              placeholder="The email they signed up with"
              className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded text-white"
            />
          </div>

          <div>
            <label className="block text-slate-300 mb-1">Assigned Operational Role</label>
            <select
              value={newStaffRole}
              onChange={(e) => setNewStaffRole(e.target.value as any)}
              className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded text-white"
            >
              <option value="CHECK_IN_STAFF">CHECK_IN_STAFF (QR scanning & re-entry)</option>
              <option value="ATTENDANCE_MANAGER">ATTENDANCE_MANAGER (Blocks & Mass Attendance)</option>
            </select>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setShowAddStaffModal(false)}
              className="px-3 py-1.5 text-slate-400 bg-slate-800 rounded"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-4 py-1.5 font-semibold text-slate-950 bg-emerald-400 hover:bg-emerald-300 rounded"
            >
              Assign Role
            </button>
          </div>
        </form>
      </Modal>

    </div>
  );
};
