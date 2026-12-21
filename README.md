# Dental Ecosystem API

Backend for the Dental Ecosystem website and Flutter app. Next.js Pages API, Prisma, PostgreSQL, Better Auth.
**API docs (Swagger): http://localhost:4000/api/docs** while `npm run dev` runs.
Development rules: `AGENTS.md`. Decisions: `docs/decisions.md`. Auth, user and admin endpoints: `docs/modules/identity/auth.md`.

See [Windows installation and verification](docs/refactor.md) and [module boundaries](docs/architecture.md).

## First run
```bash
npm install                     # also generates the Prisma client
cp .env.example .env            # fill in DATABASE_URL and BETTER_AUTH_SECRET
npm run db:migrate -- --name auth_users_staff
npm run admin:create            # first super admin from SEED_ADMIN_EMAIL / SEED_ADMIN_PASSWORD
npm run dev                     # http://localhost:4000
```

## Tests
```bash
npm test                        # unit tests, no database needed
cp .env.test.example .env.test  # separate test database
npm run db:migrate:test
npm run test:integration        # auth flow against the test database
npm run typecheck
```
