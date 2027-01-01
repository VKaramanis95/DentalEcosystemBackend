# Notifications (25 Dec 2026)

The bell for dentists and staff, with an email outbox ready for later.

## How it works

- `notifications` is a module with **no dependencies**; identity, verification, practices and rent-a-chair call it through the `Notifier` interface (`toUsers`, `toStaff`). Each call runs inside the caller's transaction, so a notification exists exactly when the change it describes does.
- One row per recipient in `notifications`: `type`, `data` (values for the text, never the other side's contact details), `link` (website path without the language), `readAt`.
- The website turns `type` + `data` into text in the reader's language (`locales/*.json` → `notifications.types.*`).
- Staff notifications go to every active staff member whose role holds the needed permission (`rolesWithPermission("verification.review")`), except the person who caused the event.

## Events

| Type | Who | When |
|---|---|---|
| LICENCE_APPROVED / LICENCE_REJECTED | the professional | licence reviewed |
| USERNAME_APPROVED / USERNAME_REJECTED | the user | username reviewed (no longer sent since 25 Dec 2026: usernames need no approval; kept for older notifications) |
| LOCATION_APPROVED / LOCATION_REJECTED | the clinic's owners | address reviewed |
| CHAIR_TAKEN_DOWN / CHAIR_REACTIVATED | the clinic's owners | listing deactivated or reactivated by staff |
| CHAIRS_PUBLISHED / CHAIRS_READY_TO_PUBLISH | the clinic's owners | address approved: chairs published automatically / chairs still to publish (`data.count`, `data.address`) |
| RENTAL_REQUESTED, RENTAL_WITHDRAWN | owners | a dentist asks for, or withdraws a request for, a chair |
| RENTAL_ACCEPTED, RENTAL_DECLINED, RENTAL_AUTO_DECLINED | the renter | the owner decides; overlapping requests declined automatically |
| RENTAL_CANCELLED | the other side | an accepted rental is cancelled (`data.by` HOST or RENTER) |
| RENTAL_REVIEWED | the other side | a rating was left (the stars stay hidden until the reader rates too) |
| RENTAL_BLOCKED | the person cancelling | the 3rd cancellation in 90 days |
| APPOINTMENT_BOOKED | the dentist | a patient booked (`data.patient`, `data.startsAt`, `data.service`, `data.clinic`) |
| APPOINTMENT_CONFIRMED | the patient | the booking (`data.dentist`, `data.address`) |
| APPOINTMENT_CANCELLED | the other side (both when the platform cancels) | `data.by` PATIENT, DENTIST, SYSTEM or STAFF; `data.cause` RENTAL_CANCELLED (a rental was cancelled), TIME_OFF, or ACCOUNT_INACTIVE (the other person's account was suspended or closed: only the remaining side is told, no reason given) |
| APPOINTMENT_NO_SHOW | the patient | the dentist marked a no-show |
| APPOINTMENT_RESCHEDULED | the dentist | the patient moved the visit (`data.startsAt` new, `data.previousStartsAt` old) |
| DENTIST_DAY_SUMMARY | the dentist | from 07:00 on a day with confirmed visits (`date`, `count`, `first`, `times`) |
| REVIEW_INVITE | the patient | from 10:00 the day after a completed visit without a review |
| APPOINTMENT_REMINDER | the patient | 24 hours and 2 hours before a confirmed visit (`POST /api/v1/jobs/reminders`) |
| REVIEW_RECEIVED | the dentist | a patient reviewed a visit (`data.rating`, `data.service`) |
| REVIEW_REJECTED | the author | staff did not approve a comment or reply (`data.part`, `data.reason`) |
| ADMIN_REVIEW_TO_CHECK | staff with verification.review | a comment or reply waits for approval |
| ADMIN_LICENCE_SUBMITTED, ADMIN_LOCATION_SUBMITTED, ADMIN_CHAIR_PUBLISHED (ADMIN_USERNAME_REQUESTED: no longer sent) | staff with `verification.review` | something waits for a check |

## API (signed in, own notifications only)

- `GET /api/v1/notifications?unread=true&page=&limit=` – newest first, `meta.unread`.
- `GET /api/v1/notifications/unread-count`
- `POST /api/v1/notifications/{id}/read` (404 for someone else's) and `POST /api/v1/notifications/read-all`.

## Email (infrastructure only, for later)

- Important types (`NOTIFICATION_TYPES[type].email`) are stored with `emailWanted = true`: an outbox.
- With `NOTIFICATION_EMAILS=true` they are sent about a second after they are made (30 Dec 2026; one run at a time, so nothing goes twice). `POST /api/v1/jobs/notification-emails` (or `/api/v1/jobs/run`, with `Authorization: Bearer <CRON_SECRET>`) sends any still waiting through the mailer and sets `emailedAt`; it does nothing while `NOTIFICATION_EMAILS=false` (default).
- Emails are written in each reader's language (`users.locale`, 29 Dec 2026): Greek or English, with names in Latin characters and dates in English for English readers (`src/modules/notifications/email/render.ts`). One failing email does not stop the others: an address the provider refuses is not tried again, any other failure waits for the next run.
- Sent about 1.5 s after the change (once the caller's transaction is saved), and by the jobs endpoint for anything left (30 Dec 2026). Each email is claimed first (`emailClaimedAt`, one conditional update), so the two never send the same one; a failed send gives it back, and a claim older than 10 minutes can be taken again.
- To switch on: `MAIL_DRIVER=brevo` with `BREVO_API_KEY` and a verified `MAIL_FROM` (see docs/email.md), `WEBSITE_URL`, `NOTIFICATION_EMAILS=true`.
