# Dental Ecosystem – Backend Rules (Next.js Pages API + Prisma + PostgreSQL + Better Auth)

The backend is its own Next.js project (`dental-ecosystem-api`), separate from the frontend project.
It contains no UI: only Pages Router API Routes (`pages/api/`). The frontend is a separate Next.js (App Router)
project that calls this API over HTTP, exactly like the Flutter app does.
It must be scalable, secure, modular, maintainable and production-ready.
It is the single API for both the Next.js website and the planned Flutter mobile app.

Follow these rules throughout development.

## 0. Stack (fixed – do not change without approval)

- Framework: Next.js (API only), TypeScript in strict mode. No `app/` folder, no pages that render UI.
- API: Pages API Routes under `pages/api/v1/**`, typed with `NextApiRequest` / `NextApiResponse`.
  Do not create App Router Route Handlers (`app/api/**/route.ts`) – all API code lives in `pages/api`.
- Clients: the Next.js website (separate project and origin) and the Flutter app. Both use only the HTTP API.
- Database: PostgreSQL.
- ORM: Prisma. Schema in `prisma/schema.prisma`, changes only through `prisma migrate`.
- Auth: Better Auth with the Prisma adapter, mounted at `pages/api/auth/[...all].ts` using its Node handler
  (`toNodeHandler(auth.handler)`) with `export const config = { api: { bodyParser: false } }`.
- Validation: Zod (request DTOs and environment variables).
- API docs: OpenAPI generated from the Zod schemas.
- Tests: Vitest (or Jest) for unit and integration tests, plus HTTP-level API tests against a separate test database.

Never introduce another ORM, auth library, validation library or framework without approval.

## 1. Source of truth

1. `docs/decisions.md` – approved decisions. Where it conflicts with the spec, decisions.md wins.
2. The approved project specification (v2.5).
3. If something is missing or conflicting, stop and ask. Never invent business rules.

Decisions already approved (full list in `docs/decisions.md`):
- One account type per user: PATIENT, DENTIST, DENTAL_TECHNICIAN (includes labs), DENTAL_SERVICES, DENTAL_BUSINESS.
  Internal staff accounts have no account type.
- Licence verification only for dentists and dental technicians. Dental Services "verified" comes from reviews.
- User status lifecycle: PENDING, ACTIVE, RESTRICTED, SUSPENDED, CLOSURE_PENDING, CLOSED, ANONYMIZED.
  PENDING and RESTRICTED sign in with limited access; the other non-active statuses cannot sign in.
- Staff roles SUPER_ADMIN, ADMIN, VERIFICATION_ADMIN, CATALOGUE_ADMIN, SUPPORT_ADMIN with the permission table in
  `src/policies/permissions.ts` (carried over from the NestJS backend).
- Passwords are stored (hashed) in our own database through Better Auth – no external identity provider.

## 2. Architecture and folder structure

Folders are organised by layer, so every file's role is clear from where it lives.
One business area keeps the same name in every layer (e.g. `users.controller.ts`, `users.service.ts`,
`users.repository.ts`, `users.dto.ts`, `user.model.ts`).

```
dental-ecosystem-api/                 # BACKEND PROJECT (the frontend is a separate project)
├── AGENTS.md                         # these rules
├── CLAUDE.md                         # one line: @AGENTS.md
├── .env.example                      # variable names only, no secrets
├── next.config.ts
├── proxy.ts                          # required by Next.js at the root; only applies CORS (middleware/cors.ts)
├── prisma.config.ts
├── tsconfig.json                     # strict: true, alias @/* -> src/*
├── vitest.config.mts                 # unit tests
├── vitest.integration.config.mts     # integration tests (separate test database)
│
├── pages/api/                        # ROUTES ONLY: map URL + HTTP method -> controller. No logic.
│   ├── auth/[...all].ts              # Better Auth endpoints
│   ├── docs/                         # Swagger: /api/docs, /api/docs/openapi.json, /api/docs/assets/*
│   └── v1/
│       ├── health.ts
│       └── users/
│           ├── me.ts                 # apiRoute({ GET: getMe })
│           ├── index.ts              # admin: list
│           └── [id]/                 # admin: get, delete, status, verification, staff-roles
│
├── src/
│   ├── controllers/                  # validate input (DTO), identify the user, call a service, send the response DTO
│   │   ├── docs.controller.ts        # Swagger page and OpenAPI document
│   │   ├── health.controller.ts
│   │   ├── users.controller.ts       # the signed-in user's own account
│   │   └── admin-users.controller.ts # staff actions on user accounts
│   ├── services/                     # business logic and workflows, transactions, coordination between areas
│   │   ├── index.ts                  # creates the service instances and wires their repositories
│   │   ├── users.service.ts
│   │   ├── admin-users.service.ts
│   │   └── audit.service.ts
│   ├── models/                       # one class per entity + rules about that single entity (no DB access)
│   │   └── user.model.ts
│   ├── repositories/                 # the only Prisma access; Prisma record <-> model mapping
│   │   ├── users.repository.ts
│   │   ├── staff-roles.repository.ts
│   │   ├── sessions.repository.ts
│   │   └── audit.repository.ts
│   ├── dtos/                         # Zod schemas: what each endpoint receives and returns
│   │   ├── users.dto.ts
│   │   └── admin-users.dto.ts
│   ├── middleware/                   # request pipeline
│   │   ├── api-handler.ts            # method dispatch, 405, error -> response, request id, no-store, logging
│   │   ├── require-auth.ts           # session (cookie or bearer) + fresh user; 401 / 403 limited access
│   │   ├── require-permission.ts     # staff permission and account-type gates
│   │   └── cors.ts                   # CORS allowlist for the website
│   ├── policies/                     # who may do what
│   │   ├── permissions.ts            # staff role -> permissions table
│   │   └── users.policy.ts           # own status, staff accounts, own SUPER_ADMIN role
│   ├── errors/                       # error classes -> HTTP status codes
│   │   ├── app.errors.ts
│   │   └── users.errors.ts
│   ├── config/                       # configuration
│   │   ├── env.ts                    # Zod-validated environment variables (read env only through this)
│   │   └── auth.ts                   # Better Auth config and hooks (calls services only)
│   ├── lib/                          # technical helpers with no business rules
│   │   ├── db.ts                     # single PrismaClient
│   │   ├── transaction.ts            # runInTransaction + DbClient type
│   │   ├── logger.ts                 # redacts passwords, tokens, cookies, medical data
│   │   ├── mailer.ts
│   │   ├── auth-emails.ts
│   │   ├── request-meta.ts           # IP / user agent for audit records
│   │   ├── openapi.ts                # OpenAPI document for Swagger (from the Zod DTOs)
│   │   └── pagination.ts
│   ├── types/                        # shared types (e.g. audit.types.ts)
│   └── generated/prisma/             # generated Prisma client (git-ignored, never edit)
│
├── scripts/
│   └── create-super-admin.ts         # npm run admin:create
│
├── prisma/
│   ├── schema.prisma
│   ├── migrations/                   # committed; never edited after deployment
│   └── seed.ts                       # development/test data only
│
├── tests/
│   ├── unit/                         # mirrors src/: controllers, services, models, dtos, middleware, config, lib
│   ├── integration/                  # real database flows (auth.flow.test.ts)
│   ├── helpers/                      # test builders (buildUser, ...)
│   └── setup.ts                      # refuses to run integration tests against a non-test database
│
└── docs/
    ├── decisions.md                  # approved decisions (override the spec)
    ├── erd.md
    ├── modules/                      # one document per business area (auth.md, ...)
    └── api/
```

Files for a new business area are added to each layer folder only when that area is built (section 13).

Request flow:

```
Website / Flutter
  -> proxy.ts -> middleware/cors.ts                 CORS only
  -> pages/api/v1/users/me.ts                       route: method -> controller
  -> middleware/api-handler.ts                      405, errors, request id
  -> controllers/users.controller.ts                requireAuth, validate DTO, call service, send response DTO
  -> services/users.service.ts                      workflow, policy check, transaction, audit
  -> models/user.model.ts                           entity rules (user.recordLogin(), user.canLogin())
  -> repositories/users.repository.ts               Prisma <-> model, save
  -> PostgreSQL
```

Layer responsibilities:
- Routes (`pages/api`): only bind HTTP methods to controller functions: `export default apiRoute({ GET: getMe })`.
- Controllers (`src/controllers`): call `requireAuth` (and `requirePermission` on staff endpoints), validate params,
  query and body with the DTO, call one service, return the response DTO. No business logic, no Prisma, no calculations.
- Services (`src/services`): all business logic and workflows. They load models through repositories, call model
  methods, check policies, coordinate several areas, run transactions and save results. Never duplicate a rule that
  already exists as a model method. No `NextApiRequest`, `NextApiResponse`, cookies or headers inside services.
  Services receive their repositories through the constructor; `services/index.ts` wires the real ones.
- Models (`src/models`): one class per entity that wraps its data and holds behaviour that belongs to that single
  entity and repeats wherever it is used, e.g. `user.recordLogin()`, `user.canLogin()`, `user.isProfessionallyVerified()`,
  `appointment.canBeCancelledBy(userId, now)`. Models never call Prisma, services, HTTP or external services; they
  change only their own state and throw domain errors when a rule is broken.
  Rule of thumb: if the logic needs only this entity's own data, it goes in the model. If it needs other entities,
  the database or external services, it goes in the service.
- Repositories (`src/repositories`): the only place that calls Prisma. Exceptions: the Better Auth Prisma adapter
  (`config/auth.ts`) and `lib/transaction.ts`. Every method accepts an optional transaction client (`DbClient`)
  so one transaction can span several repositories.
- DTOs (`src/dtos`): Zod schemas for every input and output; types are inferred with `z.infer`.
- Middleware (`src/middleware`): request handling shared by all routes – the API wrapper, authentication, CORS.
- Policies (`src/policies`): role, verification-status and ownership checks, called by services.
- Errors (`src/errors`): typed errors with a code and HTTP status; `api-handler.ts` turns them into responses.

Never mix business logic, database queries and HTTP handling in the same layer.
Dependencies point one way: routes -> controllers -> services -> models / repositories. Never the reverse.

Reference example (login, as implemented):

```ts
// src/models/user.model.ts – rules for one user, used every time
recordLogin(now: Date): void {
  this.assertCanSignIn();           // PENDING / ACTIVE / RESTRICTED, else UserCannotSignInError (403)
  this.props.lastLoginAt = now;
}

// src/services/users.service.ts – workflow
async onLogin(userId: string, meta): Promise<User> {
  return this.deps.runInTransaction(async (tx) => {
    const user = await this.requireUser(userId, tx);
    user.recordLogin(this.clock.now());
    await this.deps.users.save(user, tx);
    await this.deps.audit.record({ action: AUDIT_ACTIONS.userLoggedIn, entityType: "user", entityId: user.id, ... }, tx);
    return user;
  });
}

// src/controllers/users.controller.ts – controller
export const getMe: RouteHandler = async (req, res) => {
  const { user } = await requireAuth(req, { allowLimitedAccess: true });
  sendData(res, 200, toMeResponse(user));
};

// pages/api/v1/users/me.ts – route
export default apiRoute({ GET: getMe });
```

## 3. Controllers and routes

Each controller function must clearly show:
- what it receives: the request DTO (path params, query, body), defined as Zod schemas in `src/dtos/`;
- what it returns: the response DTO, which is the exact shape sent back to the client. Never return a model,
  a Prisma record, or fields such as password hashes, tokens or internal flags.

A controller must only:
1. Validate `req.query` and `req.body` with the DTO (`parseInput`).
2. Identify the user with `requireAuth(req)` (cookie session or `Authorization: Bearer`) on protected endpoints.
   Pass `{ allowLimitedAccess: true }` only where PENDING/RESTRICTED users may enter. Staff endpoints also call
   `requirePermission(user, "<permission>")`.
3. Call the appropriate service.
4. Send the standard response with `sendData` / `sendNoContent`.

Method dispatch (405 with `Allow`), error mapping, request id, logging and `Cache-Control: no-store` are handled once
by `src/middleware/api-handler.ts` through `apiRoute(...)` in every route file.
A controller must not contain business logic, Prisma calls, financial calculations, duplicated validation or workflows.

Clients:
- Every business operation must be reachable through a versioned API route in `pages/api/v1`.
- The website and the Flutter app are equal clients. Neither gets a private shortcut into the services or the database.

## 4. Authentication and authorization (Better Auth)

- Use Better Auth with the Prisma adapter. Generate its schema with the Better Auth CLI for the Prisma adapter, then apply it with `prisma migrate dev`.
- Website: cookie sessions. Flutter: the Bearer plugin (token in the `Authorization` header). Both must resolve to the same session and user.
- Flutter must keep tokens in secure native storage (Keychain/Keystore), never in plain preferences.
  The backend must support session revocation: log out of one device, log out of all devices, and revoke all sessions on password change, suspension or closure.
- Administrator access is a separate platform role (e.g. admin, support), independent of the commercial account types.
  Admin permissions are not inferred from account type, and their exact scope must be approved before implementation.
- Enable email verification. Do not mark a user active until they have verified their email.
- Keep Better Auth's built-in rate limiting enabled, with database storage so it works across instances.
- Store the account type, status and professional verification status in our own fields/tables, not only in Better Auth's session.
- Every protected API route checks the session itself, and every service checks the policy. No global middleware/proxy file is the only authorization layer.
- The website runs on a different origin: configure Better Auth `trustedOrigins` and cookie settings
  (cross-subdomain cookies, `Secure`, `SameSite`) for the approved domains, and send CORS with credentials only to those origins.
- Implement RBAC through policies, and verify resource ownership before any read or change of private data.
- Distinguish the account type (role) from email verification, licence verification and account status.
- Prevent access between users and between businesses. Deny by default when permissions are unclear.
- Never log passwords, tokens, session IDs or patient medical data.

## 5. Database and Prisma

Before implementing a module:
- Identify entities, relationships, cardinalities, primary/foreign keys and constraints.
- Update `docs/erd.md`.
- Review normalization and define the indexes.

During implementation:
- Use a single PrismaClient instance (`src/lib/db.ts`, globalThis-cached in development).
- Use `prisma migrate dev --name <meaningful_name>` for every schema change, in development only, and commit the migration.
- Review the generated migration SQL before committing it.
- Use `prisma.$transaction` when multiple writes must succeed or fail together.
- Avoid N+1 queries. Use `select`/`include` deliberately and paginate list queries.
- Enforce uniqueness and referential integrity in the schema, not only in code.
- Use `Decimal` for money, never floats.
- Destructive operations require explicit approval: `prisma migrate reset`, `prisma db push` on a shared database, dropping or renaming tables/columns, deleting data, and changing column types that lose data.

## 6. Modules

Each business domain is an independent area with its own files in each layer folder (controller, service, model, repository, dto):
Auth, Users and Profiles (including the status lifecycle), Dentists, Dental Technicians/Labs, Dental Services, Patients, Dental Businesses, Appointments, Subscriptions, Marketplace, Products and Offers, Orders and Payments, Clinics and Labs Brokerage, Chair Rental, Jobs, Content and Blog, Notifications, Administration.

- Areas communicate only through each other's services, never through another area's repository.
- No circular dependencies between modules.
- Do not create entities without a documented requirement.

## 7. Business rules

- Never invent business rules, pricing, commissions, permissions or workflows.
- Configurable values (fees, limits, durations, commissions) come from the database or environment, never hardcoded.
- Flag conflicting or missing requirements before implementation, and ask when a business decision is needed.

## 8. API conventions

- RESTful resources under `/api/v1/...`, plural nouns, kebab-case.
- Correct HTTP methods and status codes (200, 201, 204, 400, 401, 403, 404, 409, 422, 429, 500).
- Standard success shape: `{ data, meta? }`. Standard error shape: `{ error: { code, message, details? } }`.
- Pagination, filtering and sorting on list endpoints (`page`, `limit`, `sort`, typed filters).
- Validate every input. Never return Prisma objects directly – map them to response DTOs.
- Document every endpoint in OpenAPI: add each new `pages/api/v1` route to `V1_PATHS` in `src/lib/openapi.ts`,
  using the same Zod DTOs as the controller. A unit test fails if a route file is missing from the docs.
  Swagger is served at `/api/docs` (on in development, off in production unless `API_DOCS_ENABLED=true`).

## 9. TypeScript

- `strict: true`. No `any` – use `unknown` and narrow it.
- Explicit types for service inputs and outputs. Reuse the inferred Zod types.
- Consistent naming: `*.model.ts`, `*.service.ts`, `*.repository.ts`, `*.dto.ts`, `*.policy.ts`.

## 10. Security and GDPR

- Follow OWASP practices. Validate and sanitize all input.
- No credentials or API keys in code. Read all environment variables through `env.ts` (validated at startup).
- Rate-limit auth endpoints (Better Auth) and sensitive business endpoints.
- Protect patient and medical data: minimum necessary access and no medical data in logs.
- Support GDPR: data export, account closure and anonymization (the `anonymized` status).
- Write audit logs for sensitive operations (status changes, verification decisions, admin actions, payments, access to medical data).
- Set secure cookie settings and a strict CORS allowlist (`CORS_ORIGINS`), handled in `src/middleware/cors.ts`. Never use `*` with credentials.

## 11. Frontend boundary

- The frontend is a separate project maintained by the developer. Never edit it, and never add UI to this project.
- If a backend change requires a frontend change, describe it in the report instead of making it.
- The backend is the authoritative source of business data. Never rely on frontend validation.
- Translation files contain only static UI text. Dynamic data comes from the API.
- Keep the API contract documented. Breaking changes require a new version or approval.

## 12. Testing

Every module must include:
- Unit tests for models (every model method, no database needed), services and policies.
- Integration tests for repositories against a test database.
- API tests for the `pages/api` routes (success and failure).
- Business-rule, authorization/ownership and error-handling tests.
Test edge cases and unsuccessful scenarios, not only the happy path.
Never run tests against the development or production database.

## 13. Workflow per module

1. Review `docs/decisions.md` and the spec.
2. List functional requirements.
3. Identify entities and relationships, and update the ERD.
4. Design the Prisma schema and migration.
5. Define business rules.
6. Define API contracts (Zod DTOs + OpenAPI).
7. Implement models (entity classes and their methods).
8. Implement repositories (Prisma ↔ model mapping).
9. Implement services and policies.
10. Implement controllers (`src/controllers`) and route files (`pages/api`).
11. Implement tests and run them.
12. Update documentation.

Stop after each module and wait for review before starting the next one.

Module order (each depends on the ones before it):
1. Backend foundation and project configuration (env, shared http/error/logger, test setup)
2. Database and Prisma setup
3. Better Auth
4. Users, account types, platform roles and permissions
5. Account and professional verification, user status lifecycle
6. Profiles
7. Content and Blog
8. Find a Dentist and Appointments
9. Payments foundation (provider integration, webhooks, payment records)
10. Subscriptions
11. Marketplace, Products and Offers, Orders
12. Clinics and Labs Brokerage
13. Chair Rental
14. Jobs
15. Notifications
16. Administration

Payments come before Subscriptions and Marketplace because both charge money.

## 14. Code quality

- SOLID, DRY, KISS. No unnecessary abstractions.
- Review existing code before creating files. Reuse existing services and utilities.
- No new dependencies without justification.
- Do not refactor unrelated modules or remove existing functionality without approval.
- No mock data in production code.
- Nothing is complete until it is tested.

## 15. Concurrency and data integrity

- Prevent double-booking of appointments and chair rentals (unique/exclusion constraints plus transactions, not only an application-level check).
- Prevent duplicate orders, payments and subscriptions.
- Require idempotency keys for payment and order creation.
- Handle concurrent inventory updates safely (atomic updates or row locking).
- Enforce integrity with database constraints and transactions, not only in code.

## 16. Financial operations

- Store money as `Decimal` with an explicit currency on every financial record.
- Calculate prices, taxes, commissions, discounts and totals only on the backend. Never trust amounts sent by a client.
- Preserve the original values of completed transactions. Corrections are new records (refunds, adjustments), never edits.
- Keep a traceable history of payments, refunds and adjustments.
- Verify payment-provider webhook signatures, and process webhooks idempotently.
- Commission and fee rates come from approved configuration, never from code.

## 17. Files and documents

- Store uploads through a dedicated storage service (`src/lib/storage.ts`), never on the local filesystem in production.
- Validate file type (by content, not only extension), size and the uploader's permission.
- Keep medical files, X-rays and professional verification documents private.
- Serve private files only through authorized, short-lived signed URLs. Never use unrestricted public URLs.
- Log access to medical and verification documents in the audit log.

## 18. Environments and deployment

- Keep separate development, test, staging and production environments and databases.
- This project has no browser code: never create `NEXT_PUBLIC_*` variables here. Secrets stay on the server.
- Use `prisma migrate deploy` for approved staging and production deployments, and never `migrate dev` there.
- Back up the database before production migrations, and keep a documented restore procedure.
- Never deploy without the required tests passing.

## 19. Agent restrictions

- Implement only the module or functionality explicitly requested.
- Do not change the approved stack.
- Do not modify completed modules without authorization.
- No temporary workarounds that bypass the architecture.
- Never mark unfinished work as complete. Clearly separate implemented, tested and pending functionality in every report.
- Stop and ask before any architectural or business decision.

## 20. Report at the end of each implementation

- Files created
- Files modified
- Database changes (migrations)
- API endpoints implemented
- Business rules implemented
- Tests run and their results
- Status of each item: implemented / tested / pending
- Outstanding issues
- Decisions requiring approval
- Frontend changes the developer needs to make (if any)
