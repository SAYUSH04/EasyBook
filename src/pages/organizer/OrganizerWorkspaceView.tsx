import React, { useState, useEffect } from 'react';
import { Download, Plus } from 'lucide-react';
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
import { EmptyState } from '../../components/common/EmptyState';
import { Tabs } from '../../components/common/Tabs';
import { Modal } from '../../components/common/Modal';
import { useAuth } from '../../context/AuthContext';
import { generateCertificatePDF } from '../../utils/certificatePdf';
import { formatCurrency, formatDate, sentenceCase } from '../../utils/formatters';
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
    const reason = prompt('Why is this registration being rejected?');
    if (reason) await reviewRegistration(regId, 'REJECTED', reason);
  };

  const handlePromoteWaitlist = async () => {
    if (!currentEvent) return;
    try {
      const promoted = await promoteWaitlistedRegistration(currentEvent.id);
      alert(
        !promoted
          ? 'Nobody is on the waitlist.'
          : promoted.paymentDue
            ? `${promoted.attendeeName} now has a seat held for 24 hours. Tell them to pay from My Passes.`
            : `${promoted.attendeeName} now has a seat.`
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

  // Rejected, cancelled and waitlisted people do not hold a seat.
  const totalRegistered = registrations.filter((r) => r.status === 'APPROVED' || r.status === 'PENDING').length;
  const totalCheckedIn = registrations.filter((r) => r.physicalStatus !== 'NOT_CHECKED_IN').length;
  const attendedIds = new Set(records.filter((r) => r.status === 'PRESENT').map((r) => r.registrationId));
  const attendedCount = registrations.filter((r) => attendedIds.has(r.id)).length;
  const pctOfRegistered = (count: number) => (totalRegistered ? Math.round((count / totalRegistered) * 100) : 0);
  const certsIssuedCount = certificates.filter((c) => c.status === 'VALID').length;

  const toCheckCount = registrations.filter((r) => r.paymentStatus === 'SUBMITTED').length;
  const confirmedMoney = registrations
    .filter((r) => r.paymentStatus === 'PAID')
    .reduce((acc, r) => acc + (r.pricePaid || 0), 0);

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
    <div className="page-in w-full max-w-4xl mx-auto px-4 sm:px-6 pt-6 pb-12 space-y-6">
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-2xl font-semibold">Your events</h1>
          <button onClick={onOpenCreateWizard} className="btn btn-primary sm:hidden">
            <Plus className="w-4 h-4" />
            New event
          </button>
        </div>

        {currentEvent && (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <select
                aria-label="Event"
                value={selectedEventId}
                onChange={(e) => {
                  setSelectedEventId(e.target.value);
                  loadAll(e.target.value);
                }}
                className="field sm:w-auto sm:max-w-md sm:pr-8 font-semibold"
              >
                {events.map((evt) => (
                  <option key={evt.id} value={evt.id}>
                    {evt.name}
                  </option>
                ))}
              </select>
              <button onClick={() => setShowEditModal(true)} disabled={loading} className="btn btn-quiet">
                Edit
              </button>
              <button onClick={handleDuplicate} className="btn btn-quiet" title="Make a copy of this event">
                Duplicate
              </button>
            </div>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-soft">
              <Badge status={currentEvent.publishedStatus} />
              <span>
                {formatDate(currentEvent.date)}, {currentEvent.venue}
              </span>
            </div>
          </>
        )}
      </div>

      {loadError && (
        <p role="alert" className="p-3 bg-bad-soft rounded-[10px] text-bad">
          Your events could not be loaded. {loadError}
        </p>
      )}
      {!loading && !loadError && !currentEvent && (
        <EmptyState
          title="No events yet"
          description="Create one and share it with the people you want to invite."
          actionLabel="Create an event"
          onAction={onOpenCreateWizard}
        />
      )}

      {currentEvent && (
        <Tabs
          active={activeTab}
          onChange={setActiveTab}
          tabs={[
            { id: 'overview', label: 'Overview' },
            { id: 'attendance', label: 'Check-in' },
            { id: 'attendees', label: 'Attendees', count: registrations.length },
            { id: 'payments', label: 'Payments', count: toCheckCount },
            { id: 'certificates', label: 'Certificates', count: certificates.length },
            { id: 'staff', label: 'Staff', count: staff.length },
            { id: 'exports', label: 'Downloads' },
            { id: 'settings', label: 'Status' },
          ]}
        />
      )}

      {activeTab === 'overview' && currentEvent && (
        <div className="space-y-8">
          <section>
            <h2 className="text-lg font-semibold">
              {totalRegistered} of {currentEvent.capacity} seats taken
            </h2>
            <ul className="mt-2 divide-y divide-line border-y border-line">
              {[
                { stage: 'Registered', count: totalRegistered },
                { stage: 'Checked in', count: totalCheckedIn },
                { stage: 'Attended a session', count: attendedCount },
                { stage: 'Qualify for a certificate', count: eligibleIds.size },
                { stage: 'Certificate issued', count: certsIssuedCount },
              ].map((step) => (
                <li key={step.stage} className="py-3 grid grid-cols-[1fr_auto_3rem] sm:grid-cols-[14rem_1fr_3rem_3rem] items-center gap-x-4">
                  <span>{step.stage}</span>
                  <span className="hidden sm:block h-1.5 rounded-full bg-tint overflow-hidden">
                    <span
                      className="block h-full rounded-full bg-brand transition-[width] duration-500"
                      style={{ width: `${Math.min(100, pctOfRegistered(step.count))}%` }}
                    />
                  </span>
                  <span className="text-right font-semibold tabular-nums">{step.count}</span>
                  <span className="text-right text-soft tabular-nums">{pctOfRegistered(step.count)}%</span>
                </li>
              ))}
            </ul>
          </section>

          <ul className="divide-y divide-line border-y border-line">
            <li className="py-4 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="font-semibold">
                  {confirmedMoney > 0 ? `${formatCurrency(confirmedMoney)} in confirmed payments` : 'No confirmed payments'}
                </h3>
                <p className="text-soft">
                  {toCheckCount === 0
                    ? 'Nothing waiting for you to check.'
                    : `${toCheckCount} ${toCheckCount === 1 ? 'payment is' : 'payments are'} waiting for you to check.`}
                </p>
              </div>
              <button onClick={() => setActiveTab('payments')} className="btn btn-soft">
                Open payments
              </button>
            </li>
            <li className="py-4 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="font-semibold">Check people in</h3>
                <p className="text-soft">Scan passes at the door and at each session.</p>
              </div>
              <button onClick={() => setActiveTab('attendance')} className="btn btn-soft">
                Open check-in
              </button>
            </li>
            <li className="py-4 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="font-semibold">Waitlist</h3>
                <p className="text-soft">Give a free seat to the first person waiting.</p>
              </div>
              <button onClick={handlePromoteWaitlist} className="btn btn-soft">
                Promote next person
              </button>
            </li>
          </ul>
        </div>
      )}

      {activeTab === 'attendance' && currentEvent && (
        <AttendanceWorkspace event={currentEvent} onRefreshEvent={() => loadAll()} />
      )}

      {activeTab === 'payments' && currentEvent && (
        <PaymentsPanel key={currentEvent.id} event={currentEvent} registrations={registrations} onChanged={() => loadAll()} />
      )}

      {activeTab === 'attendees' && currentEvent && (
        <div className="space-y-4">
          <div className="flex flex-wrap gap-2">
            <input
              type="search"
              aria-label="Search attendees"
              placeholder="Name, email, booking ID or team"
              value={attendeeSearch}
              onChange={(e) => setAttendeeSearch(e.target.value)}
              className="field sm:flex-1"
            />
            <select
              aria-label="Status"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="field flex-1 sm:flex-none sm:w-auto"
            >
              <option value="ALL">Everyone</option>
              <option value="APPROVED">Approved</option>
              <option value="PENDING">Pending</option>
              <option value="WAITLISTED">Waitlisted</option>
              <option value="REJECTED">Rejected</option>
            </select>
            <button onClick={() => exportAttendeesCsv(currentEvent, registrations)} className="btn btn-quiet">
              <Download className="w-4 h-4" /> CSV
            </button>
          </div>

          {filteredRegistrations.length === 0 ? (
            <p className="py-10 text-center text-soft">
              {registrations.length === 0 ? 'Nobody has registered yet.' : 'Nobody matches that search.'}
            </p>
          ) : (
            <ul className="divide-y divide-line border-y border-line">
              {filteredRegistrations.map((reg) => (
                <li key={reg.id} className="py-4 flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-semibold break-words">{reg.attendeeName}</p>
                    <p className="text-soft break-words">
                      {reg.attendeeEmail}
                      {reg.attendeePhone && `, ${reg.attendeePhone}`}
                    </p>
                    <p className="text-sm text-soft">
                      {reg.ticketName}, booking {reg.bookingId}
                    </p>
                    {reg.teamName && (
                      <p className="text-sm text-soft">
                        Team {reg.teamName} ({reg.teamMembers?.length || 1} members)
                      </p>
                    )}
                  </div>

                  <div className="flex flex-col sm:items-end gap-2 shrink-0">
                    <div className="flex flex-wrap gap-1.5">
                      <Badge status={reg.status} />
                      <Badge status={reg.physicalStatus} />
                    </div>
                    {(reg.paymentStatus || !!reg.waitlistNumber) && (
                      <p className="text-sm text-soft">
                        {reg.paymentStatus && PAYMENT_LABELS[reg.paymentStatus]}
                        {reg.paymentStatus && !!reg.waitlistNumber && ', '}
                        {!!reg.waitlistNumber && `number ${reg.waitlistNumber} on the waitlist`}
                      </p>
                    )}
                    {reg.status === 'PENDING' && isUnpaid(reg) ? (
                      <button onClick={() => setActiveTab('payments')} className="btn btn-soft">
                        Open payment
                      </button>
                    ) : (
                      reg.status === 'PENDING' && (
                        <div className="flex gap-2">
                          <button onClick={() => handleApproveRegistration(reg.id)} className="btn btn-soft">
                            Approve
                          </button>
                          <button onClick={() => handleRejectRegistration(reg.id)} className="btn btn-quiet text-bad">
                            Reject
                          </button>
                        </div>
                      )
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {activeTab === 'certificates' && currentEvent && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-soft">Who gets one: {describeCertificateRule(currentEvent.certificateSettings)}.</p>
            <button
              onClick={() => exportCertificatesCsv(currentEvent, certificates, registrations)}
              className="btn btn-quiet"
            >
              <Download className="w-4 h-4" /> CSV
            </button>
          </div>

          {registrations.length === 0 ? (
            <p className="py-10 text-center text-soft">Nobody has registered yet.</p>
          ) : (
            <ul className="divide-y divide-line border-y border-line">
              {registrations.map((reg) => {
                const count = records.filter((r) => r.registrationId === reg.id && r.status === 'PRESENT').length;
                const issuedCert = certificates.find((c) => c.registrationId === reg.id);

                return (
                  <li key={reg.id} className="py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="font-semibold break-words">{reg.attendeeName}</p>
                      <p className="text-soft break-words">{reg.attendeeEmail}</p>
                      <p className="text-sm text-soft">
                        {count} of {blocks.length} sessions attended
                        {issuedCert && <span className="block break-all">{issuedCert.certificateNumber}</span>}
                      </p>
                    </div>
                    <div className="shrink-0">
                      {issuedCert ? (
                        <button onClick={() => generateCertificatePDF(issuedCert)} className="btn btn-quiet">
                          <Download className="w-4 h-4" /> Download PDF
                        </button>
                      ) : eligibleIds.has(reg.id) ? (
                        <button onClick={() => handleIssueCertForReg(reg)} className="btn btn-soft">
                          Issue certificate
                        </button>
                      ) : (
                        <span className="text-soft">Does not qualify yet</span>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}

      {activeTab === 'staff' && currentEvent && (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
            <p className="text-soft max-w-lg">
              Volunteers sign up first, then you add them here. They get a Check-in page for this event only, after
              reloading the site.
            </p>
            <button onClick={() => setShowAddStaffModal(true)} className="btn btn-primary shrink-0">
              <Plus className="w-4 h-4" /> Add staff
            </button>
          </div>

          {staff.length === 0 ? (
            <p className="py-10 text-center text-soft">No staff on this event yet.</p>
          ) : (
            <ul className="divide-y divide-line border-y border-line">
              {staff.map((s) => (
                <li key={s.id} className="py-4 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-semibold break-words">{s.userName}</p>
                    <p className="text-soft break-words">{s.userEmail}</p>
                    <p className="text-sm text-soft">
                      {sentenceCase(s.role)}
                      {s.permissions.length > 0 && `. Can use: ${s.permissions.map((p) => p.replace(/_/g, ' ').toLowerCase().replace('qr', 'QR')).join(', ')}.`}
                    </p>
                  </div>
  
                  {s.role !== 'ORGANIZER' && (
                    <button onClick={() => handleRemoveStaff(s.id)} className="btn btn-quiet text-bad shrink-0">
                      Remove
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {activeTab === 'exports' && currentEvent && (
        <div>
          <p className="text-soft">CSV files open in Excel or Google Sheets.</p>
          <ul className="mt-4 divide-y divide-line border-y border-line">
            {[
              {
                title: 'Attendees',
                description: 'Bookings, contact details and teams',
                onClick: () => exportAttendeesCsv(currentEvent, registrations),
              },
              {
                title: 'Attendance',
                description: 'Who was present at each session',
                onClick: () => exportSessionAttendanceMatrixCsv(currentEvent, registrations, blocks, records),
              },
              {
                title: 'Certificates',
                description: 'Certificate IDs and verification links',
                onClick: () => exportCertificatesCsv(currentEvent, certificates, registrations),
              },
              {
                title: 'History',
                description: 'Every check-in, session and certificate action, in order',
                onClick: async () => {
                  const logs = await fetchAuditLogsForEvent(currentEvent.id);
                  exportAuditLogsCsv(currentEvent, logs);
                },
              },
            ].map((file) => (
              <li key={file.title} className="py-4 flex items-center justify-between gap-3">
                <div>
                  <h3 className="font-semibold">{file.title}</h3>
                  <p className="text-soft">{file.description}</p>
                </div>
                <button onClick={file.onClick} aria-label={`Download ${file.title.toLowerCase()}`} className="btn btn-soft shrink-0">
                  <Download className="w-4 h-4" /> CSV
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      {activeTab === 'settings' && currentEvent && (
        <fieldset>
          <legend className="text-soft">People can only book while registration is open.</legend>
          <div className="mt-4 divide-y divide-line border-y border-line">
            {(
              ['DRAFT', 'PUBLISHED', 'REGISTRATION_OPEN', 'REGISTRATION_CLOSED', 'ONGOING', 'COMPLETED', 'CANCELLED'] as const
            ).map((st) => (
              <label key={st} className="flex items-center gap-3 min-h-12 cursor-pointer">
                <input
                  type="radio"
                  name="event-status"
                  checked={currentEvent.publishedStatus === st}
                  onChange={() => handleStatusChange(st)}
                  className="w-5 h-5 accent-brand"
                />
                <span className={currentEvent.publishedStatus === st ? 'font-semibold' : ''}>{sentenceCase(st)}</span>
              </label>
            ))}
          </div>
        </fieldset>
      )}

      {showEditModal && currentEvent && (
        <EventEditModal
          event={currentEvent}
          sessionCount={blocks.length}
          onClose={() => setShowEditModal(false)}
          onSaved={() => loadAll(currentEvent.id)}
        />
      )}

      <Modal
        isOpen={showAddStaffModal}
        onClose={() => setShowAddStaffModal(false)}
        title="Add staff"
        subtitle={currentEvent?.name}
        maxWidth="md"
      >
        <form onSubmit={handleAddStaffSubmit} className="space-y-4">
          <label className="block">
            <span className="block font-medium mb-1">Name</span>
            <input
              type="text"
              required
              value={newStaffName}
              onChange={(e) => setNewStaffName(e.target.value)}
              className="field"
            />
          </label>
          <label className="block">
            <span className="block font-medium mb-1">Email</span>
            <input
              type="email"
              required
              value={newStaffEmail}
              onChange={(e) => setNewStaffEmail(e.target.value)}
              placeholder="The email they signed up with"
              className="field"
            />
          </label>
          <label className="block">
            <span className="block font-medium mb-1">What they can do</span>
            <select value={newStaffRole} onChange={(e) => setNewStaffRole(e.target.value as any)} className="field">
              <option value="CHECK_IN_STAFF">Scan passes and handle re-entry</option>
              <option value="ATTENDANCE_MANAGER">Also run sessions and mark groups present</option>
            </select>
          </label>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setShowAddStaffModal(false)} className="btn btn-quiet">
              Cancel
            </button>
            <button type="submit" className="btn btn-primary">
              Add
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
