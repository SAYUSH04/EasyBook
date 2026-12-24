# Firestore security model

Rules live in `firestore.rules`. Tests live in `tests/firestore.rules.test.mjs` and run
against the Firestore emulator with `npm run test:rules` (needs Java 11+).

## Who is who

- **Platform role** is `users/{uid}.role`: `ATTENDEE`, `ORGANIZER`, `VOLUNTEER` or `ADMIN`.
  Only an `ADMIN` can change `role` or `organizationId`. The first admin is set by hand in
  the Firebase console.
- **Event owner** is `events/{eventId}.organizerId`.
- **Event staff** is a doc at `eventStaff/{eventId}_{userId}` whose `permissions` array grants
  capabilities on that one event. `FULL_ACCESS` (or staff role `ORGANIZER`) can only be granted
  by the event owner or an admin. Staff never get access to other events.

## What each collection allows

| Collection | Read | Write |
|---|---|---|
| users | own doc; admin all | create own as `ATTENDEE` with no `organizationId`; edit only `name`, `phone`, `department`, `college`, `avatar`, `updatedAt`; admin anything |
| events | public unless `DRAFT`; drafts to owner, staff, admin | create: `ORGANIZER`/`ADMIN` as themselves; edit: owner, admin, `EVENT_SETTINGS`/`FULL_ACCESS` staff; `organizerId` never changes |
| registrations | own (`userId`), event owner, admin, assigned staff | create: signed-in user for themselves on a `REGISTRATION_OPEN` event, initial state only (no self-approval when `approvalRequired`); attendee may only cancel; approval staff change status fields; check-in staff change physical-status fields; event managers change certificate fields; full-access roles everything except ids |
| teams | leader, members (`memberIds`), event staff/owner/admin | create: leader as themselves on an open event; edit: leader (while registration is open) or full-access roles; delete: full-access roles |
| eventStaff | own assignment; owner/admin/`MANAGE_STAFF` | owner/admin; `MANAGE_STAFF` staff can assign others but not organizer access or themselves |
| tickets | public | event managers |
| certificates | public (verification) | event managers issue/revoke; admin deletes |
| attendanceBlocks | signed-in users | attendance managers |
| attendanceRecords | the attendee, attendance staff | attendance staff, `actorId` must be the caller |
| attendanceAuditLogs | full-access roles | append-only by event staff, `actorId` must be the caller |
| communications | full-access or `COMMUNICATION` staff | same, `sentBy` must be the caller; no edits |
| eventActivities | event staff | event staff; no edits |

Everything else is denied.

## What the client has to do

- Rules are not filters. List queries must be scoped so every possible result is readable:
  attendees query `registrations` with `where('userId', '==', uid)`, organizers with
  `where('eventId', '==', id)`, and public event listings must filter out `DRAFT`.
- Create profiles with `role: 'ATTENDEE'`, no `organizationId`, and `email` equal to the
  signed-in user's email.
- Write staff assignments with the id `${eventId}_${userId}` and a real Firebase uid.
- Registrations must include `id` (equal to the doc id) and `userId`.
- Team docs need `eventId`, `leaderId` and `memberIds` (uids).

## Known limits (need server-side code)

- Ticket capacity, `registeredCount` and waitlist numbers are not enforced by rules. An attendee
  on an event without approval can mark themselves `APPROVED` even when tickets are sold out.
  Move registration into a Cloud Function or transaction when payments/capacity matter.
- QR signing still happens in the client; it needs a server-held secret.
