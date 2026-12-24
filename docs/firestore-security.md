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
| events | public unless `DRAFT`; drafts to owner, staff, admin | create: `ORGANIZER`/`ADMIN` as themselves; edit: owner, admin, `EVENT_SETTINGS`/`FULL_ACCESS` staff; `organizerId` never changes; `registeredCount` is written only by Cloud Functions |
| registrations | own (`userId`), event owner, admin, assigned staff | created, approved, rejected, cancelled and promoted only by Cloud Functions; check-in staff change physical-status fields; event managers change certificate fields; full-access roles everything except ids, ticket, price, payment, status and pass; nobody deletes |
| teams | leader, members (`memberIds`), event staff/owner/admin | create: leader as themselves on an open event; edit: leader (while registration is open) or full-access roles; delete: full-access roles |
| eventStaff | own assignment; owner/admin/`MANAGE_STAFF` | owner/admin; `MANAGE_STAFF` staff can assign others but not organizer access or themselves |
| tickets | public | event managers, except the seat counters |
| paymentSettings | owner, admin, `FULL_ACCESS` staff | owner and admin only, so staff cannot redirect the money |
| paymentReferences | nobody | Cloud Functions only |
| certificates | public (verification) | event managers issue/revoke, never with the attendee's email; admin deletes |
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
- Book, approve, reject, cancel and promote through the callable functions in `functions/src/booking.ts`.
- Team docs need `eventId`, `leaderId` and `memberIds` (uids).

## Seats

Rules cannot count tickets, so `functions/src/booking.ts` does it in a Firestore transaction:

- `registerForEvent` checks that registration is open, then takes a seat, or a waitlist place if the
  event is full and has a waitlist. It sets the price, status and booking id itself. One registration
  per account per event, and one seat per registration (also for a team).
- `setRegistrationStatus` approves, rejects or cancels. Pending and approved registrations hold a seat;
  rejecting or cancelling releases it.
- `promoteWaitlisted` gives a free seat to whoever has waited longest.

## Payments

`functions/src/payments.ts` handles tickets with a price. Free tickets skip all of this.

1. Booking holds the seat for 30 minutes (`PENDING`, `paymentStatus: DUE`) and copies the event's UPI ID onto the registration.
2. The attendee pays and sends the 12-digit UPI reference with `submitPayment` (`SUBMITTED`). The hold no longer runs out.
3. The owner, an admin or `FULL_ACCESS` staff call `reviewPayment`: `CONFIRM` approves the registration (`PAID`), and
   `NOT_RECEIVED` gives the attendee 24 hours to correct the number. `issuePassToken` refuses unpaid registrations.
4. `releaseUnpaidSeats` runs every 5 minutes and cancels bookings whose time ran out (`RELEASED`).
5. Cancelling a paid registration marks it `REFUND_DUE`; `reviewPayment` with `REFUNDED` records that the money was sent back.

`npm run test:booking` tests this against the emulator, including 150 simultaneous bookings for 100 seats.

## Known limits

- EasyBook never sees UPI payments, so it cannot check them. The organizer must look for each reference number in their
  bank or UPI app before confirming. The app only makes sure one reference is not used twice.
