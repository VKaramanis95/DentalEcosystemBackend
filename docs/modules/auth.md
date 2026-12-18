# Area: Auth, users and staff

## Rules and where they live

| Rule | Where |
|---|---|
| New users start PENDING; dentists/technicians get licence review PENDING | `User.initialStateFor` |
| Sign-up needs a valid account type; clients cannot set status or verification | `UsersService.initialStateForSignUp`, `input: false` fields |
| PENDING, ACTIVE, RESTRICTED may sign in; others cannot | `User.canSignIn` / `assertCanSignIn` (session hook + every request) |
| PENDING and RESTRICTED only reach endpoints with `allowLimitedAccess` | `requireAuth` (`src/middleware/require-auth.ts`) |
| Email confirmed → PENDING becomes ACTIVE | `User.markEmailVerified` |
| Each login updates `lastLoginAt` and is audited (one transaction) | `User.recordLogin`, `UsersService.onLogin` |
| Allowed status transitions and closure timestamps | `User.changeStatus` |
| Suspending/closing revokes all sessions | `AdminUsersService.changeStatus` |
| Licence review only for dentists/technicians | `User.setVerificationStatus` |
| Role → permissions table | `src/policies/permissions.ts` |
| Own status, staff accounts, own SUPER_ADMIN role | `src/policies/users.policy.ts` |
| Every admin action is audited | `AdminUsersService` |

## Endpoints

Better Auth (`/api/auth/*`) uses its own response format; `/api/v1/*` uses ours (`{ data, meta? }` / `{ error: { code, message, details? } }`).

### Everyone

| Method | Path | Body | Notes |
|---|---|---|---|
| POST | `/api/auth/sign-up/email` | `name, email, password, accountType, callbackURL?` | Creates a PENDING user, signs them in, sends the confirmation email. |
| POST | `/api/auth/sign-in/email` | `email, password, rememberMe?` | Website: session cookie. Flutter/admin panel: `set-auth-token` response header. |
| POST | `/api/auth/sign-out` | – | Ends the current session. |
| GET | `/api/auth/verify-email?token=…&callbackURL=…` | – | Link in the email. PENDING → ACTIVE. |
| POST | `/api/auth/send-verification-email` | `email, callbackURL?` | Resend the link. |
| GET | `/api/auth/get-session` | – | Current session, or `null`. |
| GET | `/api/auth/list-sessions` | – | Signed-in devices. |
| POST | `/api/auth/revoke-session` | `token` | Log out one device. |
| POST | `/api/auth/revoke-other-sessions` | – | Log out other devices. |
| POST | `/api/auth/revoke-sessions` | – | Log out everywhere (NestJS `logout-all`). |
| POST | `/api/auth/request-password-reset` | `email, redirectTo` | Does not reveal whether the email exists. |
| POST | `/api/auth/reset-password` | `newPassword, token` | Revokes all sessions. |
| POST | `/api/auth/change-password` | `currentPassword, newPassword, revokeOtherSessions?` | |
| GET | `/api/v1/users/me` | – | Who is signed in: account type, status, `limitedAccess`, verification, `staffRoles`, `permissions`. Works with limited access. |
| GET | `/api/v1/health` | – | `{ data: { status: "ok" } }` |

`accountType`: `PATIENT` · `DENTIST` · `DENTAL_TECHNICIAN` (includes labs) · `DENTAL_SERVICES` · `DENTAL_BUSINESS`

### Admin panel (staff, ACTIVE account, permission shown)

| Method | Path | Permission | Body | Result |
|---|---|---|---|---|
| GET | `/api/v1/users?page=1&limit=20` | users.read | – | `{ data: AdminUser[], meta: { page, limit, total, totalPages } }` |
| GET | `/api/v1/users/{id}` | users.read | – | `{ data: AdminUser }` |
| PATCH | `/api/v1/users/{id}/status` | users.manage | `{ status }` | `{ data: AdminUser }` |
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
- Existing NestJS users (bcrypt passwords) are not migrated; this API starts with a new database.

## Not built yet
Licence document upload, closure/anonymization workflows, profiles, social login, 2FA.
