# Dental Ecosystem backend

The modules ship as one Next.js application. Each owns its writes and exposes an explicit named API in index.ts. Internal files import siblings directly. Each container.ts wires services to their repositories, the transaction runner and audit recorder.

## Allowed imports

An arrow means the caller may import the target. An absent edge forbids the dependency. Platform uses shared infrastructure and the generated client. No module imports composition.

```mermaid
flowchart TD
  C[Composition] --> A[Appointments]
  A --> D
  A --> R
  A --> P
  A --> I
  A --> N[Notifications]
  C --> D[Directory]
  C --> R[Rent a chair]
  D --> P
  D --> F
  D --> I
  D --> R
  C --> P[Practices]
  C --> V[Verification]
  C --> F[Profiles]
  C --> I[Identity]
  R --> P
  R --> I
  P --> I
  V --> I
  F --> I
  R --> S[Platform]
  P --> S
  V --> S
  F --> S
  I --> S
```

## Public contracts

Each business entry point exports its HTTP controllers and the schemas and constants needed for OpenAPI. See each index.ts for the exact names.

| Owner | Responsibilities and calls |
| --- | --- |
| [Identity](modules/identity/auth.md) | Better Auth, sessions, accounts, staff roles and [usernames](modules/identity/usernames.md). requireAuth, requirePermission, assertHasPermission, UserRead, AccountType, ACCOUNT_TYPES, VerificationStatus, getApprovedUsername, setProfessionalVerification and bootstrapSuperAdmin. The admin script delegates to bootstrapSuperAdmin. |
| [Verification](modules/verification/licences.md) | licencesService handles submission, retrieval and review. A status change goes through identity.setProfessionalVerification(userId, status, tx) inside the review transaction. |
| [Profiles](modules/profiles/dentist-profiles.md) | dentistProfilesService reads and saves dentist profiles using the authenticated identity. |
| [Practices](modules/practices/practices.md) | Organizations, membership, locations, premises approval and practice requests. getOwnedLocation, isLocationOwner, getLocationSummary and assertVerifiedDentist provide access checks and plain data. LocationSummary and PremisesReviewState describe read contracts. The Location class stays private. |
| [Rent a chair](modules/rent-a-chair/chairs.md) | chairsService handles resources, listings, facilities, price versions, publication, staff review and search. Ownership checks use the practices API. |
| [Directory](modules/directory/directory.md) | "Find a dentist": public search and profiles (read only). Uses identity's optionalAuth (signed-in visitors see more prices), practices' priceFor and catalogue, profiles' specialties and languages, rent-a-chair's workBlocks (rental days of dentists who rent a chair). |
| [Appointments](modules/appointments/appointments.md) | Patients book listed dentists instantly; cancel, complete, no-show. Uses directory's getListedDentist (addresses, hours, rental blocks, services), practices' usage check, rent-a-chair's rental-cancelled hook and appointment counts, notifications. |
| [Notifications](modules/notifications/notifications.md) | The bell for dentists and staff (no dependencies; other modules call its Notifier inside their transaction) and an email outbox for later. |

Platform exposes shared files for database access, transactions, audit actions and recording, environment, validation, pagination, errors, request metadata, mail, logging, CORS and HTTP handling. Authentication middleware belongs to identity. Keep rules for one record on the model and workflows in services. Avoid speculative modules and events.

## Request flow

Pages API routes bind methods to exported controllers with apiRoute. Controllers authenticate, parse input, call services and serialize DTOs. The Better Auth catch-all delegates to the identity Node handler and retains the body-parser setting. Health belongs to platform. Documentation routes use composition, where openapi.ts assembles exported contracts. The root proxy handles CORS.

## Data boundaries

Only the owner writes its business tables. When a workflow needs another owner to write, invoke its public command with the existing transaction client. Never open an independent transaction for that command or duplicate audit records.

| Repository | Permitted read-only joins | Purpose |
| --- | --- | --- |
| Chairs | searchPublished, findPublished | Check premises, organization and owner eligibility and project approved public usernames. |
| Chairs | listForReview | Supply location and owner context for staff. |
| Licences | listForReview | Show applicant identity to reviewers. |
| Directory | search, findDentist, areas | Public projection of verified dentists: profile, clinic public name, approved active addresses with map point, patient hours and services. Never email, phones, legal name, chairs or rentals. |
| Practices | listLocationsForReview, listRequestsForOwner | Supply identity details for authorized staff or owners. |

Keep existing filters, projections, ordering and pagination. Separate infrastructure exceptions cover Better Auth's Prisma adapter, database cascades on account deletion, audit records in the caller's transaction and integration test setup, assertions and cleanup. Unit tests and fixtures can exercise internals. The practices fixture uses the private container to run service workflows without exposing model instances to business modules.

Run `npm run check:architecture` to resolve relative and @/ imports using TypeScript, check import directions, reject internal and self-index imports and detect cycles. It scans application code, scripts, proxy, Prisma source and integration tests. Generated code, unit tests and fixtures are outside the import graph. Review table ownership and query projections separately because import checks cannot prove SQL behavior.

## Extracting a module later

The single database, shared transactions and cross-domain reads still couple the modules. Before extraction, inventory foreign keys and cascades, assign storage ownership, version contracts, replace joins with an authorized query API or synchronized read model, and design failure recovery and idempotency for workflows that lose atomicity. Plan a data backfill, reconciliation, staged cutover and rollback. No event bus is installed.
