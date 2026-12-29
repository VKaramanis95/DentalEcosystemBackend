# Appointments

Patients book listed dentists (27 Dec 2026). Follows the v2.5 rules: instant booking with no acceptance step, a
dentist never booked twice at the same time, service, duration and price frozen at booking, cancellation by either side,
and completion or no-show by the dentist. Who and where can be booked comes from "Find a dentist" (directory), so the
public profile and the booking always agree.

## Where and when

| Address | Working windows |
| --- | --- |
| Own (the dentist owns the clinic) | The address's weekly patient hours, on each date |
| Rented chair | The accepted rental's working times (`rentalId` is stored on the visit) |

- Free starts: a 15-minute step from each window's start; the visit (service duration) fits inside the window.
- Every CONFIRMED visit of the dentist at any address is taken out.
- At least 2 hours ahead, at most 8 weeks ahead (as far as "Find a dentist" shows rental days).
- `GET /api/v1/dentists/{slug}/availability?locationId&serviceId&from&days` (public, up to 14 days). `serviceId` is
  the service `id` on the public profile.

- `GET /api/v1/dentists/next-times?ids=a,b,c&service=&days=6` (public, up to 20 dentists): for the search results
  card, each address of each dentist (`places`, own first) with its first days with free times within two weeks, for
  the searched service there, else a check-up, else the address's first service (28 Dec 2026). The card shows one tab
  per address and the days as "from 09:00"; choosing a day opens the profile on that day, through sign-in when needed.

## Booking

- `POST /api/v1/appointments` `{ dentistId, locationId, serviceId, date, time, note? }`: patient accounts only (403
  `APPOINTMENT_PATIENTS_ONLY`).
- The dentist's and patient's users rows are locked (stable order), the free times are computed again in the same
  transaction, and the start must be one of them (409 `SLOT_NOT_AVAILABLE`). Parallel requests for one time: one wins.
- The patient has no overlapping visit (409 `APPOINTMENT_OVERLAP`) and at most 5 upcoming (409 `APPOINTMENT_LIMIT`).
- The note has no phone numbers, emails or links (400 `APPOINTMENT_CONTACT_DETAILS`). No clinical details asked.
- A price the dentist keeps for the practice (HIDDEN) is stored as null.
- Notifications: APPOINTMENT_BOOKED to the dentist (with the patient's name), APPOINTMENT_CONFIRMED to the patient.

## After booking

| Action | Who | When |
| --- | --- | --- |
| Cancel `POST /appointments/{id}/cancel { reason? }` | patient or dentist | until the start; from 30 minutes before, late (reason required, `lateCancellation`) |
| Complete `POST /appointments/{id}/complete` | dentist | from the start |
| No-show `POST /appointments/{id}/no-show` | dentist | 30 minutes after the start (patient told) |

Lists: `GET /appointments/mine` (patient) and `GET /appointments/dentist` (dentist), `scope=upcoming|past`.
Each response gives local date and times at the address, `cancel.canCancel`, `cancel.lateFrom`, `canComplete`,
`canMarkNoShow`. The dentist sees the patient's name; no contact details either way (in-app only).

## Time off (28 Dec 2026)

- `GET/POST /api/v1/appointments/time-off`, `DELETE /api/v1/appointments/time-off/{id}` (dentists).
- Whole days (`startDate`–`endDate`, no times) or set hours (`startTime` on the first day to `endTime`, up to
  `24:00`, on the last), at one address (`locationId`) or all (null, Europe/Athens). Up to a year.
- Free times leave it out (with the dentist's visits). Rentals are not changed.
- Visits already booked in it and not yet started come back as 409 `TIME_OFF_CONFLICTS` (`details.appointments`:
  date, times, patient, service, clinic). Sent again with `cancelAppointments: true` and a `reason`, they are
  cancelled by the dentist and the patients told (`data.cause = TIME_OFF`).
- `meta.places` on the list: the addresses the dentist can choose (as listed in "Find a dentist").

## Reviews (28 Dec 2026)

- `POST /api/v1/appointments/{id}/review { rating 1–5, comment? }`: the patient of a COMPLETED visit, once, within 30
  days of completion (409 `REVIEW_NOT_ALLOWED`: NOT_COMPLETED, EXPIRED, ALREADY_REVIEWED). The dentist is told.
- Stars count at once (average and count on the card and profile). The comment, and the dentist's one reply
  (`POST /reviews/{id}/reply`, again after a rejection), are public only once staff approve them (v2.5: "approved
  text only"). No editing yet.
- Public `GET /dentists/{slug}/reviews`: newest first, the reviewer as "Νίκος Α.", approved texts only,
  `meta.summary` (average, count, stars 1–5). Hidden reviews do not show or count.
- Staff with verification.review: `GET /reviews/moderation?state=TO_CHECK|HIDDEN|ALL`, `POST /reviews/{id}/moderate`
  (approve, or reject with a reason the author is told), `POST /reviews/{id}/hide` (with a reason).
- Appointment responses carry `review.canReview`, `review.deadline` and `review.given`.

## Reminders (28 Dec 2026)

- The patient gets a reminder **24 hours** before a confirmed visit and another **2 hours** before. A visit booked
  less than 24 hours ahead gets only the 2-hour one; one booked less than 2 hours ahead cannot exist (2 hours' notice).
- Each is sent once (`reminderDaySentAt`, `reminderHoursSentAt`, set in the same transaction as the notification and
  only if still empty), so the job can run as often as you like, even twice at once. Cancelled visits get none.
- The reminder is a normal notification (`APPOINTMENT_REMINDER`): it shows in the bell at once and its email goes out
  with the other emails when `NOTIFICATION_EMAILS=true`. The email gives date and time in Greek time, dentist, clinic,
  address and service.
- Commands:
  - `npm run appointments:send-reminders` (add `-- --dry-run` to only list them, `-- --now 2027-01-11T08:00:00Z` to
    act as if it were then; `--now` refuses to send in production);
  - all scheduled jobs: `/api/v1/jobs/run` (endpoint, Bearer CRON_SECRET) or `npm run jobs:run`, every 5 minutes;
    see docs/jobs.md.

## Morning summary and review invitations (29 Dec 2026)

- From 07:00 Greek time, each dentist with confirmed visits that day gets one DENTIST_DAY_SUMMARY (count, first time,
  all times; once per dentist and day, `dentist_day_summaries`).
- From 10:00 the day after a completed visit with no review, the patient gets one REVIEW_INVITE linking to "My
  reviews" (`reviewInviteSentAt`); only visits of the last 7 days, so older ones are not chased.
- Both run with the scheduled jobs (docs/jobs.md): `/api/v1/jobs/day-summaries`, `/api/v1/jobs/review-invites`, or all of
  them with `/api/v1/jobs/run` / `npm run jobs:run`, every 5 minutes.

## Patient pages (29 Dec 2026)

- `GET /reviews/mine`: the reviews the patient wrote, with the states of their comment and of the dentist's reply.
- Favourite dentists (`favorite_dentists`): `PUT` / `DELETE /favorites/{dentistId}` (listed dentists only, up to 50,
  saving twice changes nothing), `GET /favorites` (the saved dentists still listed, as search cards, newest first),
  `GET /favorites/ids` (for the hearts). Patients only; nobody else sees them.
- The patient's home page uses `/appointments/mine` (upcoming, and past ones with `review.canReview`), the counts of
  favourites and reviews; the dentist's home page uses `/appointments/dentist`, waiting rental requests and
  `/reviews/received`.

## Moving a visit (29 Dec 2026)

- The patient moves a confirmed visit to another free time of the same dentist, at the same address and with the same
  service length (the service, its price and the note stay as booked). Booking rules apply: 2 hours' notice, 8 weeks
  ahead, no overlap with their other visits.
- Until 30 minutes before the visit, at most **2 times** per visit (`rescheduleCount`). After that: cancel and book again.
- `GET /appointments/{id}/reschedule-times` lists the free times; the visit's own time counts as free (it can move by
  15 minutes) but its current start is not listed. `POST /appointments/{id}/reschedule { date, time }` moves it.
- Same row (id, history, review stay); the dentist gets APPOINTMENT_RESCHEDULED (new and previous time); reminders are
  sent again for the new time. At a rented chair the rental of the new time is recorded.
- 409 `APPOINTMENT_RESCHEDULE` with `details.reason`: STATUS, LATE, LIMIT, SAME_TIME. Dentists do not move visits (they
  cancel with a reason); a dentist's proposal that the patient accepts is left for later.

## The patient's mobile phone (29 Dec 2026)

- Booking needs the patient's mobile the first time (`phone` in the booking, 400 `PHONE_REQUIRED` while none is
  saved); it is saved for the next bookings, and the patient changes it with `PUT /appointments/phone`.
- Accepted: Greek mobiles 69… (with or without +30 / 0030), or + and another country's code (8–15 digits). Stored as
  + and digits (`patient_contacts`, its own table, deleted with the account). Greek landlines are refused
  (`PHONE_INVALID`).
- Who sees it: the dentist of a visit, from booking until 7 days after its start, never on a cancelled visit
  (`patient.phone` in the appointment; null otherwise and always for the patient's own view); staff in the person's
  appointments. The note to the dentist still refuses phone numbers.
- The review demo script saves the test number +306900000000 for a patient without one.

## Staff (28 Dec 2026)

- **Suspending or closing an account** (any status in which the person can no longer sign in: SUSPENDED,
  CLOSURE_PENDING, CLOSED) cancels all their upcoming visits, as patient and as dentist, in the same transaction as
  the status change. `cancelledBy` is STAFF (the staff member's id), no reason is stored and only the other side is
  told (`cause` ACCOUNT_INACTIVE), so the account's status stays private. `PATCH /users/{id}/status` returns
  `meta.appointmentsCancelled`. Reactivating does not bring visits back. RESTRICTED keeps them.
- **Staff see a person's visits**: `GET /appointments/staff?userId=&side=patient|dentist&scope=upcoming|past`
  (users.read) with `meta.history`: upcoming, completed, no-shows, cancelled by them (late ones too) and cancelled
  by others.
- **Staff cancel a visit**: `POST /appointments/{id}/staff-cancel { reason }` (support.manage), until the start,
  reason 5+ characters, told to both sides; it never counts as a late cancellation for either.
- Website: Admin → Users (real data): search by name or email, type and status filters, a person's page with the
  status change (warning when appointments will be cancelled) and their appointments with the cancel action.

## With other modules

- Practices: upcoming visits block hiding or deleting an address (`APPOINTMENTS`); any past visit blocks deleting it
  (`APPOINTMENT_HISTORY`, hide it instead), because visits are kept as history.
- Rent a chair: cancelling an accepted rental cancels the renter's upcoming visits at that chair in the same
  transaction and tells the patients (`data.cause = RENTAL_CANCELLED`; by the renter = DENTIST, by the host =
  SYSTEM). Rental responses give `appointments` (upcoming visits) and the cancel response `meta.appointmentsCancelled`.
- Hooks register when the appointments and rent-a-chair containers load; every API route imports
  `src/composition/wiring.ts` so they are in place whichever route a new server process serves first.

## Not yet

A dentist proposing a new time (the patient accepts), editing reviews and reporting them, disputes of a no-show (48 hours), Reserved Capacity
and paid booking plans, SMS reminders, a morning summary for dentists.

## Trying the review flow without waiting (development)

`npm run demo:review-flow` (options `--dentist`, `--patient`, `--admin` emails, `--stars`, `--comment`) books the
dentist's first free time as the patient, moves that test visit 2 hours into the past, marks it completed, reviews it
and approves the comment, using the same services as the site. It refuses to run with NODE_ENV=production.
