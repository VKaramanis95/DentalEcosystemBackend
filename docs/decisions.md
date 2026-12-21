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
- Facilities come from a fixed list (suction, sterilisation, X-ray, micromotor, assistant, parking …), each included or an extra with a fixed price.

## Pending approval
- The account type cannot be changed after sign-up.
- Password length 8–128; session 7 days, refreshed daily; verification link valid 24 hours.
- Auth rate limits per IP: sign-in 5/min, sign-up 3/min, password reset and resend verification 3 per 5 min.
- Email provider and email wording/language.
- User deletion is permanent (as in NestJS); GDPR closure/anonymization may replace it later.
