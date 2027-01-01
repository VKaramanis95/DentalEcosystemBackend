# Approved decisions

Where this file conflicts with the v2.5 specification, this file wins (AGENTS.md section 1).

## Stack
- Separate backend project (`dental-ecosystem-api`), independent of the Next.js frontend.
- Next.js Pages API routes, TypeScript strict, PostgreSQL, Prisma, Better Auth, Zod, Vitest.
- Approved 20 Dec 2026. Organize the backend as a modular monolith with five business modules, a shared platform and OpenAPI composition. Use explicit public entry points and keep writes with the owning module. Preserve the existing HTTP contracts, single database and transactions. See [architecture](architecture.md).
- One API for the website, the admin panel and the Flutter app.

## Accounts (carried over from the NestJS backend)
- One account type per user: PATIENT, DENTIST, DENTAL_TECHNICIAN, DENTAL_SERVICES, DENTAL_BUSINESS.
  Internal staff accounts have no account type.
- Dental laboratories belong to the DENTAL_TECHNICIAN account type.
- Passwords are stored (hashed) in our own database through Better Auth – no external identity provider.
- Licence verification (NOT_REQUIRED / PENDING / VERIFIED / REJECTED) applies only to dentists and dental technicians.
- Dental Services "verified" status comes from reviews, not licence checks.

- Every account has a first name and a last name (decided 18 Dec 2026); `name` is "First Last".

## Sign-in and status (NestJS rule, confirmed 17 Dec 2026)
- New accounts are signed in straight after registering.
- Email confirmation at sign-up is switched by `REQUIRE_EMAIL_VERIFICATION` (decided 18 Dec 2026: **off for now**).
  Off: new accounts start ACTIVE with full access and no email is sent. On (later): new accounts start PENDING
  (limited access) and get a confirmation email; confirming makes them ACTIVE.
- PENDING and RESTRICTED users can sign in with limited access: only endpoints that allow it (e.g. `/users/me`).
- SUSPENDED, CLOSURE_PENDING, CLOSED and ANONYMIZED cannot sign in; their sessions are revoked when the status is set.
- Confirming the email moves PENDING to ACTIVE.
- Allowed status changes (admin): PENDING → ACTIVE/SUSPENDED/CLOSURE_PENDING; ACTIVE → RESTRICTED/SUSPENDED/CLOSURE_PENDING;
  RESTRICTED → ACTIVE/SUSPENDED/CLOSURE_PENDING; SUSPENDED → ACTIVE/RESTRICTED/CLOSURE_PENDING;
  CLOSURE_PENDING → ACTIVE (closure cancelled)/CLOSED. CLOSED → ANONYMIZED belongs to the data-erasure workflow (not built).
- The user is reloaded on every request, so suspensions and role changes apply immediately.

## Staff and permissions (NestJS)
- Staff roles: SUPER_ADMIN, ADMIN, VERIFICATION_ADMIN, CATALOGUE_ADMIN, SUPPORT_ADMIN. A user may hold several.
- Permissions: SUPER_ADMIN = all; ADMIN = users.read, users.manage, verification.review, catalogue.manage, support.manage;
  VERIFICATION_ADMIN = users.read, verification.review; CATALOGUE_ADMIN = catalogue.manage; SUPPORT_ADMIN = users.read, support.manage.
- Staff cannot change their own status; only staff.manage may change a staff account;
  a super admin cannot remove their own SUPER_ADMIN role.
- The first super admin is created with `npm run admin:create`.

## Practices, premises and chairs (decided 19 Dec 2026, following the v2.5 specification)
- Principle: everything can be prepared privately at once; an admin approval is needed only when something becomes public or involves money.
- Only dentists with a VERIFIED licence can own a clinic, work at another practice or (later) list chairs.
- A clinic is a business (`organizations`) with one or more addresses (`locations`); a dentist's right to practise at an address is a separate record (`dentist_locations`).
- New or moved addresses need an admin premises approval (`verification.review`) before they are public. Name, label and phone changes do not.
- Working at another dentist's practice: the dentist requests, the clinic owner approves or declines, and can later revoke.
- Chairs (step B): listing only at first (no rental requests or payments); only owners of approved premises list chairs. Changed 19 Dec 2026: a verified owner publishes at once and staff check afterwards (mark checked or take down with a reason); phone numbers, emails, links and messenger names are refused in the texts.
- A chair can be prepared as a private draft before its address is approved; it is published only with an APPROVED address, at least one price and a description (20+ characters).
- Prices are per hour, day or calendar month, in whole euro cents, kept as versions; a price change applies at once and needs no new review. Content changes on a published listing keep it public and put it back on the staff check list.
- Find a chair (19 Dec 2026): only verified dentists, signed in, see published chairs at approved addresses of other clinics; they see the municipality and the owner's approved username (anonymous without one), never the exact address, clinic or private names.
- Public username (19 Dec 2026): any non-staff account may choose one (3–30 Latin letters/digits, single . _ -, not its real first/last name, no staff-like words, phone numbers or links); staff with verification.review approve it; the previously approved one stays visible while a change waits.
- Chair limit (20 Dec 2026): every clinic address declares its number of chairs (1–30), checked by the admin in the premises review; raising it sends the address back to review. The owner can list at most that many chairs there, so publishing needs no admin approval. Existing addresses got the number of chairs they already list (at least 1).
- Chair deactivation (20 Dec 2026): staff can deactivate a published chair with a reason; the owner can edit it but cannot publish it again; only staff reactivate it. The description (20+ characters) is required when the chair is added.
- Taking a clinic off public view (20 Dec 2026): the owner can deactivate an address or the whole clinic, and reactivate it, but not while it has appointments with patients or rented chairs (checked once those features exist). Delete is permanent and only when nothing is attached (no appointments, rentals, chairs or associates).
- Associates removed (21 Dec 2026): a dentist works at another clinic by renting a chair there, so asking to join another dentist's practice (search practices, practice requests, approve/decline/revoke) was removed from the API and the site. Old associate links were deleted; only the owners' own links stay.
- Chair rentals (21 Dec 2026): requests by the hour, day or calendar month with the chair's minimum; the price is frozen at request; the owner accepts or declines and overlapping waiting requests are declined automatically; unanswered requests expire at the start; names, clinic, exact address and contact are shown only after acceptance. Waiting or current rentals block deleting the chair and deactivating or deleting the address. Payments and cancelling an accepted rental come later.
- Rental ratings (21 Dec 2026): after an accepted rental ends, both sides rate each other once within 14 days (1–5 stars, optional comment); a rating is shown once both have rated or the 14 days are over. Requests show the requester's username and rating as a renter; Find a chair shows the owner's rating as a host.
- Facilities come from a fixed list (suction, sterilisation, X-ray, micromotor, assistant, parking …), each included or an extra with a fixed price.

## Pending approval
- The account type cannot be changed after sign-up.
- Password length 8–128; session 7 days, refreshed daily; verification link valid 24 hours.
- Auth rate limits per IP: sign-in 5/min, sign-up 3/min, password reset and resend verification 3 per 5 min.
- Email provider and email wording/language.
- User deletion is permanent (as in NestJS); GDPR closure/anonymization may replace it later.

## 2026-12-22 – Cancelling accepted rentals
Both sides may cancel up to 48 hours before the start. To stop abuse, the 3rd cancellation within 90 days blocks that side for 14 days: a renter cannot request chairs; a host has all chairs hidden. Accepted rentals are kept. Payments are postponed.

## 2026-12-22 – Opening hours and services per address
Weekly hours with up to two intervals a day (a break at midday is common). Services from a fixed catalogue plus custom ones, with duration and a "from" price. Holidays, exceptions and per-dentist hours are left for later.

## 2026-12-21 – Only clinic opening hours
Hourly rentals outside the clinic's opening hours are refused rather than stretching the clinic's hours. Each dentist's own hours were built and then withdrawn the same day at the owner's request, to keep the product simple: patients will book within the clinic's opening hours (and, for a renter, within the rental).

## 2026-12-22 – Days and months follow the clinic's hours; chair hours are for hourly rent
The dentist describes their clinic once (addresses, opening hours, services). A chair for rent has what is included and one or more ways to rent it (hour, day, month) with prices and minimums. Day and month renters work the clinic's opening hours on its open days (a day rental is charged per open day); hourly renters pick hours inside the chair's hours, which the owner sets inside the opening hours. This replaces the 21 Dec idea of a working time on each day or month price. Overlaps compare real working times so mornings and afternoons can be rented separately.

## 2026-12-22 – Patient hours and chair rental hours are separate
A dentist sees his own patients at some hours and rents chairs at others (often afternoons, evenings or Saturdays), so each address has two independent weekly schedules: patient hours and chair rental hours. Day and month rentals work the rental hours; the hours of hourly rent sit inside them and are cut when they shrink. Patient hours never affect chairs. Both live in one table with a `kind` column; the rental hours started as a copy of the existing hours so nothing in use changed.

## 2026-12-23 – The clinic hours are the rental hours; chairs have no hours of their own
The owner sets one schedule for renting, the clinic hours, separate from his patient hours. Every rental falls inside them: by the hour the renter picks the hours, by the day or month they are worked in full. Per-chair hours were removed to keep the form simple.

## 2026-12-23 (later) – Hours per chair; the clinic details are for patients
The owner sets when each chair can be rented in the chair form itself; two chairs may differ. The address's hours and services are only what he offers his own patients. Every rental falls inside the chair's hours: by the hour the renter picks, by the day or month they are worked in full.

## 2026-12-25 – Platform commission on chair rentals
One percentage for everyone, deducted from the owner (the renter pays the listed price). Finance admins change it; each change applies to new requests and is kept as history, and every rental freezes the rate of its request. Only the owner sees it. Collected once payments exist.

## 2026-12-25 – Notifications with an email outbox
A bell for dentists and staff across the dentist's lifecycle (licence, username, address, chair, every rental step) and for the staff's review queues. Notifications is a module without dependencies, called inside each change's transaction. Emails are infrastructure only: important notifications wait in an outbox, sent by a command once a provider is chosen and NOTIFICATION_EMAILS=true.

## 2026-12-25 – Find a dentist: public, verified, prices chosen per service
The directory needs no sign-in. It lists dentists with a verified licence, an active account, a profile and at least one approved, active address of their own clinic; only those addresses show. It shows the clinic's public name and the exact practice address with its map point, but no phone or email: patients will contact dentists through the platform. Each dentist chooses per service who sees the price (everyone, signed-in users, nobody), as on Doctor Anytime; the result card shows one service with its price, like other directories. The map point is found automatically from the address (OpenStreetMap) and the dentist can move it.

## 2026-12-25 – Chairs go live when the address is approved
The owner can press Publish while the address waits for its review: the chair is published as soon as staff approve the address, and the owner is told. Drafts he has not published yet get a reminder instead. Before, he had to come back after the approval and press Publish.

## 2026-12-25 – Username at sign-up, no staff approval
The registration form asks for the public username and it applies at once; it only has to be free (case-insensitive) and follow the automatic rules (format, not the person's real names, no contact details or staff-like words). Staff no longer approve usernames; the review endpoints and the admin page were removed, and waiting names were made public by a migration.

## 2026-12-25 – Renters appear in Find a dentist on their rental days
A dentist who rents a chair is listed at that address on the days of accepted rentals (next 8 weeks), from the moment the owner accepts, with their own services. Both sides agree: the owner per chair (default on), the renter per rental (default on). Days come from the rentals, not typed by hand, so they are verified and disappear on cancellation. When appointments arrive, cancelling a rental day that has patient appointments will show the appointments first, notify the patients and count towards the cancellation limit.

## 2026-12-25 — Renters get default services automatically

Renters got lost entering hours, services, prices and durations. Hours already come from the rental; now, on the first
accepted rental, a renter without services gets the usual services of their specialty (no prices). They edit them on
the rentals page itself instead of the profile. Rejected: a separate setup wizard (more steps for the same result).

## 2026-12-27 — Patient appointments

Patients book listed dentists themselves, following the v2.5 rules: instant booking (no acceptance), 15-minute steps
inside the own address's patient hours or the rental's working times, 2 hours' notice, 8 weeks ahead, no double
booking of a dentist anywhere, 5 upcoming visits per patient. Either side cancels until the start (late within 30
minutes, with a reason); the dentist marks completed or no-show (after 30 minutes). Cancelling a rental cancels the
renter's visits at that chair and tells the patients. Addresses with visits are hidden rather than deleted. Not yet:
rescheduling, reviews, disputes, time off, paid booking plans. Payments and email confirmation stay for later.

## 2026-12-27 — Hooks loaded by every route

Rent-a-chair and appointments register hooks with other modules when their containers load. A Next.js route only
loads what it imports, so a fresh server process could miss them (e.g. chairs not published when an address is
approved). Every API route now imports `src/composition/wiring.ts`, which loads both.

## 2026-12-28 — Dentist time off

Dentists close whole days or hours, at one address or all. Booked visits are never cancelled silently: the dentist
sees them first and cancels them with a reason (patients told), or changes the dates. Rentals stay as they are.

## 2026-12-28 — Patient reviews

One review per completed visit, by its patient, within 30 days; 1–5 stars count at once; comment and the dentist's
one reply are public after staff approval (v2.5 "approved text only"); reviewer shown as first name and initial;
staff can hide a review. Editing and reporting reviews are left for later.

## 2026-12-28 — Appointment reminders

Patients are reminded 24 hours and 2 hours before a confirmed visit, by notification and email, once each (sent-at
columns, claimed in the same transaction as the notification). A visit booked after a reminder's moment skips that
reminder. One scheduled command (`npm run jobs:run`, every 5 minutes) runs reminders and then the email outbox, so the
server needs no other schedule. SMS and a dentist morning summary are left for later.

## 2026-12-28 — Staff and appointments

An account that can no longer sign in (suspended, closing, closed) loses its upcoming appointments: they are
cancelled as STAFF in the status change's transaction and only the other side is told, without the reason (a
person's account status is private). Restricted accounts keep theirs. Staff with users.read see a person's
appointments and a short record (completed, no-shows, own and late cancellations); support.manage can cancel one with
a reason both sides see, never counted as late. The admin Users section of the website now uses real data, with
search by name or email.

## 2026-12-29 — Patient's mobile phone

As on Doctoranytime, the patient gives a mobile phone at the first booking (kept for the next ones, changeable). The
dentist of the visit sees it from booking until 7 days after the start (not on cancelled visits), so the practice can
call about delays or changes; staff see it too. Greek numbers must be mobiles. No SMS confirmation of the number for
now (needs an SMS provider). Kept in its own table, owned by appointments, not on the user account.

## 2026-12-29 — Suspension ends chair rentals

A suspended or closed dentist's accepted chair rentals not ended yet (as renter or owner) are cancelled by the platform,
without counting towards anyone's cancellation limit, together with the renter's patient visits there; waiting requests
are withdrawn or declined; their chairs leave Find a chair. Reactivating restores nothing.

## 2026-12-29 — Patients move their appointments

The patient can move a confirmed visit to another free time of the same dentist, address and service, until 30 minutes
before and at most twice per visit; the dentist is told and reminders restart. Dentists still only cancel; a
dentist-proposed new time that the patient accepts is left for later.

## 2026-12-29 — Real patient and dentist home pages

The demo patient pages (home, my reviews, favourites, profile) and the dentist's home page now use real data.
Patients save favourite dentists (heart on card and profile, up to 50, private) and book again from them or from
a past visit. Patients can correct their name; professionals cannot (their name is checked with the licence). The
patient profile shows only what is stored: name, email and the mobile for appointments (no city or language).

## 2026-12-29 — Morning summary, review invitations, closing an account

Dentists get one summary of the day's visits from 07:00; patients one invitation to review from 10:00 the day after a
completed visit (last 7 days only). Users can download their data (JSON) and close their account with their password:
it stops at once (CLOSURE_PENDING, sessions ended, upcoming appointments and rentals cancelled), support can reopen it
within 30 days, then the personal data is erased (status ANONYMIZED: name "Ανώνυμος", email replaced, sign-in data,
username, phone, favourites, notifications, profile, licences, staff roles and time off deleted). Appointments, reviews,
rentals, practices and the audit log stay without personal data. Staff cannot close their own account. Export and
erasure live in composition because they touch every module's tables.

## 2026-12-29 — Scheduled jobs as endpoints

Every scheduled job is also an endpoint (`/api/v1/jobs/run` for all, `/api/v1/jobs/{job}` for one), protected by
`CRON_SECRET` as a Bearer token, so the platform can run on hosts without cron (Vercel Cron, external schedulers).
`npm run jobs:run` stays for servers with cron and runs the same code (`src/composition/jobs/`). See docs/jobs.md.

## 2026-12-29 — Names and texts on the English website

Like Doctoranytime, texts people write (biography, service names, reviews, reasons) stay in the language they were
written in; nothing is machine-translated. Two additions: a dentist may write an optional English biography
(`biographyEn`) and English names for custom services (`customNameEn`), which the English website shows instead; and
the website marks Greek text with `lang="el"` so the visitor's browser offers to translate it.

Names are not translated but written in Latin characters by ELOT 743, the standard of Greek passports
(`src/platform/text/latin.ts`; the website has a copy in `src/lib/i18n/latin.ts`). People may choose their own form:
patients (`users.nameLatin`, in "My profile"), dentists (`dentist_profiles.displayNameLatin`) and clinic owners
(`organizations.publicNameLatin`); empty means automatic. Responses give the name as the English website shows it in
`...Latin` fields; "Find a dentist" finds names typed in Latin characters too. Latin text is never turned into Greek.
Emails are still sent in Greek; sending them in each user's language needs the language stored per user (later).
Addresses follow the same rule: the website shows street and area in Latin characters on the English website.
The area (`municipality`) must be written in Greek letters (400 otherwise), so the Greek website shows it in Greek;
the address lookup returns the map's Greek name for the area (`municipality` in `POST /locations/locate`) for the form
to offer. Writing the same address in other letters or accents ("Chaidari" → "Χαϊδάρι") is not an address change:
no new premises review and the map point stays.

## 2026-12-29 — Email provider and the user's language

Emails go through Brevo's API (`MAIL_DRIVER=brevo`, docs/email.md): an EU provider with a free plan, no extra package
(plain HTTPS). Every user has a language (`users.locale`, `el` or `en`), taken at sign-up from the website's language
and updated at sign-in and when the user switches language; account and notification emails are written in it.

## 2026-12-30 — Notification emails go out at once

The outbox stays (the email is saved with the change, so nothing is lost and a booking never waits for the provider),
but the API now sends the new emails in the background about 1.5 seconds after the change. The jobs endpoint remains
the safety net for anything that failed. Each email is claimed in the database before sending, so the two (or several
API instances) never send the same one.
