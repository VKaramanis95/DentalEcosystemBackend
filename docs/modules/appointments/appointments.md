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
  - `npm run jobs:run`: reminders, then the waiting notification emails. **Schedule this every 5 minutes** on the
    server (Windows Task Scheduler or cron). One part failing does not stop the other; the exit code is 1 if any failed.

## With other modules

- Practices: upcoming visits block hiding or deleting an address (`APPOINTMENTS`); any past visit blocks deleting it
  (`APPOINTMENT_HISTORY`, hide it instead), because visits are kept as history.
- Rent a chair: cancelling an accepted rental cancels the renter's upcoming visits at that chair in the same
  transaction and tells the patients (`data.cause = RENTAL_CANCELLED`; by the renter = DENTIST, by the host =
  SYSTEM). Rental responses give `appointments` (upcoming visits) and the cancel response `meta.appointmentsCancelled`.
- Hooks register when the appointments and rent-a-chair containers load; every API route imports
  `src/composition/wiring.ts` so they are in place whichever route a new server process serves first.

## Not yet

Rescheduling (consent-based), editing reviews and reporting them, disputes of a no-show (48 hours), Reserved Capacity
and paid booking plans, SMS reminders, a morning summary for dentists.

## Trying the review flow without waiting (development)

`npm run demo:review-flow` (options `--dentist`, `--patient`, `--admin` emails, `--stars`, `--comment`) books the
dentist's first free time as the patient, moves that test visit 2 hours into the past, marks it completed, reviews it
and approves the comment, using the same services as the site. It refuses to run with NODE_ENV=production.
