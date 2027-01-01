# Area: Auth, users and staff

## Rules and where they live

| Rule | Where |
|---|---|
| New users start ACTIVE, or PENDING when `REQUIRE_EMAIL_VERIFICATION=true`; dentists/technicians get licence review PENDING | `User.initialStateFor` |
| Sign-up needs a valid account type; clients cannot set status or verification | `UsersService.initialStateForSignUp`, `input: false` fields |
| PENDING, ACTIVE, RESTRICTED may sign in; others cannot | `User.canSignIn` / `assertCanSignIn` (session hook + every request) |
| PENDING and RESTRICTED only reach endpoints with `allowLimitedAccess` | `requireAuth` (`src/modules/identity/middleware/require-auth.ts`) |
| Email confirmed → PENDING becomes ACTIVE | `User.markEmailVerified` |
| Each login updates `lastLoginAt` and is audited (one transaction) | `User.recordLogin`, `UsersService.onLogin` |
| Allowed status transitions and closure timestamps | `User.changeStatus` |
| Suspending/closing revokes all sessions | `AdminUsersService.changeStatus` |
| Licence review only for dentists/technicians | `User.setVerificationStatus` |
| Role → permissions table | `src/modules/identity/policies/permissions.ts` |
| Own status, staff accounts, own SUPER_ADMIN role | `src/modules/identity/policies/users.policy.ts` |
| Every admin action is audited | `AdminUsersService` |

## Endpoints

All endpoints can be tried in Swagger at **http://localhost:4000/api/docs** (development; set `API_DOCS_ENABLED=true` elsewhere).

Better Auth (`/api/auth/*`) uses its own response format; `/api/v1/*` uses ours (`{ data, meta? }` / `{ error: { code, message, details? } }`).

### Everyone

| Method | Path | Body | Notes |
|---|---|---|---|
| POST | `/api/auth/sign-up/email` | `firstName, lastName, name, email, password, accountType, callbackURL?` | Creates the user and signs them in. ACTIVE straight away, or PENDING + confirmation email when `REQUIRE_EMAIL_VERIFICATION=true`. |
| POST | `/api/auth/sign-in/email` | `email, password, rememberMe?` | Website: session cookie. Flutter/admin panel: `set-auth-token` response header. |
| POST | `/api/auth/sign-out` | – | Ends the current session. |
| GET | `/api/auth/verify-email?token=…&callbackURL=…` | – | Link in the email. PENDING → ACTIVE. |
| POST | `/api/auth/send-verification-email` | `email, callbackURL?` | Resend the link. |
| GET | `/api/auth/get-session` | – | Current session, or `null`. |
| GET | `/api/auth/list-sessions` | – | Signed-in devices. |
| POST | `/api/auth/revoke-session` | `token` | Log out one device. |
| POST | `/api/auth/revoke-other-sessions` | – | Log out other devices. |
| POST | `/api/auth/revoke-sessions` | – | Log out everywhere (NestJS `logout-all`). |
| POST | `/api/auth/request-password-reset` | `email, redirectTo` | Always answers `{ status: true }`, so it does not reveal whether the email exists. Accounts that cannot sign in (suspended, closed, anonymized) get no email. 3 requests per 5 minutes. |
| GET | `/api/auth/reset-password/{token}?callbackURL=` | – | The link in the email. Redirects to `callbackURL?token=...`, or `callbackURL?error=INVALID_TOKEN` when the link is wrong or expired. `callbackURL` must be on a trusted origin (`CORS_ORIGINS`). |
| POST | `/api/auth/reset-password` | `newPassword, token` | The link works once, for 1 hour. Ends all sessions of the user and writes `auth.password_reset` to the audit log. Errors: `INVALID_TOKEN`, `PASSWORD_TOO_SHORT`, `PASSWORD_TOO_LONG`. |
| POST | `/api/auth/change-password` | `currentPassword, newPassword, revokeOtherSessions` | Signed in only. The website sends `revokeOtherSessions: true`: every other session ends and this device gets a new session token (`set-auth-token` header and `token` in the body). Writes `auth.password_changed` to the audit log. 5 attempts per 5 minutes. Errors: `INVALID_PASSWORD` (wrong current password), `PASSWORD_TOO_SHORT`, `PASSWORD_TOO_LONG`, 401 when not signed in. |
| POST | `/api/auth/change-password` | `currentPassword, newPassword, revokeOtherSessions?` | |
| GET | `/api/v1/users/me/export` | – | The user's data as a JSON file (GDPR access): account, profile, licences, phone, appointments, reviews, rentals, practices, notifications, activity. Built in `src/composition/data-export.ts`. |
| POST | `/api/v1/users/me/closure` | – | `{ password }`: the user closes their account (GDPR erasure). CLOSURE_PENDING at once (sessions end, appointments and rentals cancelled); personal data erased after 30 days by `npm run jobs:run` (`src/composition/account-erasure.ts`). 400 `WRONG_PASSWORD`, 403 staff. |
| PATCH | `/api/v1/users/me/name` | – | Patients correct `{ firstName, lastName }` (1–80 characters each); `name` is rebuilt. Professionals get 403 (their name is checked with the licence). |
| GET | `/api/v1/users/me` | – | Who is signed in: account type, status, `limitedAccess`, verification, `staffRoles`, `permissions`. Works with limited access. |
| GET | `/api/v1/health` | – | `{ data: { status: "ok" } }` |

`firstName` and `lastName` are required (1–80 characters each, extra spaces removed). `name` must still be sent
(Better Auth requires it) but the server always rebuilds it as "firstName lastName". It is stored for Better Auth and
email greetings only and is not returned by `/api/v1` responses. Missing names: `400 INVALID_NAME`.

`accountType`: `PATIENT` · `DENTIST` · `DENTAL_TECHNICIAN` (includes labs) · `DENTAL_SERVICES` · `DENTAL_BUSINESS`

### Admin panel (staff, ACTIVE account, permission shown)

| Method | Path | Permission | Body | Result |
|---|---|---|---|---|
| GET | `/api/v1/users?q=&accountType=&status=&page=1&limit=20` | users.read | – | `{ data: AdminUser[], meta: { page, limit, total, totalPages } }`; `q` = part of the name or email (2+ characters) |
| GET | `/api/v1/users/{id}` | users.read | – | `{ data: AdminUser }` |
| PATCH | `/api/v1/users/{id}/status` | users.manage | `{ status }` | `{ data: AdminUser, meta: { appointmentsCancelled } }`; suspending or closing cancels the person's upcoming appointments |
| PATCH | `/api/v1/users/{id}/verification` | verification.review | `{ verificationStatus }` | `{ data: AdminUser }` |
| POST | `/api/v1/users/{id}/staff-roles` | staff.manage | `{ role }` | `201 { data: AdminUser }`, 409 if already held |
| DELETE | `/api/v1/users/{id}/staff-roles/{role}` | staff.manage | – | `{ data: AdminUser }`, 404 if not held |
| DELETE | `/api/v1/users/{id}` | staff.manage | – | `{ data: { deleted: true } }` |

Sign-in refusals (Better Auth format `{ code, message }`): `401 INVALID_EMAIL_OR_PASSWORD`, `403 ACCOUNT_SUSPENDED`,
`403 ACCOUNT_CLOSURE_PENDING`, `403 ACCOUNT_CLOSED`, `403 ACCOUNT_NOT_ACTIVE`; sign-up with a used email:
`422 USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL`; `429` too many attempts. Clients should match on `code`, not on the message.

Errors: `400 VALIDATION_ERROR` (bad id/body, invalid transition, own status), `401` no session or account no longer active,
`403` missing permission / limited access (`EMAIL_NOT_CONFIRMED`, `ACCOUNT_RESTRICTED`), `404`, `409`.

## Differences from the NestJS API (for the admin panel and frontend)

| NestJS | New API |
|---|---|
| `POST /auth/register` → `{ accessToken, refreshToken, user }` | `POST /api/auth/sign-up/email` (also needs `name`) → token in `set-auth-token` header |
| `POST /auth/login` → `{ accessToken, refreshToken, user }` | `POST /api/auth/sign-in/email` → cookie or `set-auth-token` header |
| `POST /auth/refresh` | Not needed: the session token is refreshed automatically while in use (7 days) |
| `POST /auth/logout` / `logout-all` | `POST /api/auth/sign-out` / `POST /api/auth/revoke-sessions` |
| `GET /auth/me` | `GET /api/v1/users/me` (same fields plus `name`, `limitedAccess`, `professionallyVerified`) |
| `GET/PATCH/POST/DELETE /users/...` | Same paths under `/api/v1/users/...`, responses wrapped in `{ data }`; list is paginated |
| Header `Authorization: Bearer <accessToken>` | Header `Authorization: Bearer <set-auth-token value>` |

## Clients
- **Website:** call with `credentials: "include"`; put its origin in `CORS_ORIGINS`.
- **Admin panel and Flutter:** read `set-auth-token` after sign-in, store it securely, send `Authorization: Bearer <token>`.
  Use `/api/v1/users/me` → `permissions` to decide which admin menus to show.

## Deployment notes
- The proxy/load balancer must overwrite `x-forwarded-for` (used for rate limits and audit IPs).
- Production refuses to start with `MAIL_DRIVER=log` or a non-https `BETTER_AUTH_URL`.
- Confirmation and password-reset emails are in Greek or English (29 Dec 2026): the language of the website page the request came from (the link's `callbackURL`), else the user's `locale`. Sign-up takes `locale` (`el`/`en`, default `el`); `PUT /api/v1/users/me/locale` changes it.
- Existing NestJS users (bcrypt passwords) are not migrated; this API starts with a new database.

## Not built yet
Licence document upload, closure/anonymization workflows, social login, 2FA.
