# Approved decisions

Where this file conflicts with the v2.5 specification, this file wins (AGENTS.md section 1).

## Stack
- Separate backend project (`dental-ecosystem-api`), independent of the Next.js frontend.
- Next.js Pages API routes, TypeScript strict, PostgreSQL, Prisma, Better Auth, Zod, Vitest.
- Folders by layer: models, controllers, services, repositories, middleware, dtos, policies, errors.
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

## Pending approval
- The account type cannot be changed after sign-up.
- Password length 8–128; session 7 days, refreshed daily; verification link valid 24 hours.
- Auth rate limits per IP: sign-in 5/min, sign-up 3/min, password reset and resend verification 3 per 5 min.
- Email provider and email wording/language.
- User deletion is permanent (as in NestJS); GDPR closure/anonymization may replace it later.
