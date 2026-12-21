# Windows PowerShell installation and verification

Use a fresh sibling directory so obsolete files cannot shadow moved modules. Keep the existing backend intact. Use Node 24, npm and PostgreSQL 17. Adjust the archive path if the download is elsewhere.

```powershell
$parent = Join-Path $HOME 'Desktop\WebSites'
$old = Join-Path $parent 'DentalEcosystemBackend'
$new = Join-Path $parent 'DentalEcosystemBackend-Modular'
if (Test-Path $new) { throw 'Choose a new, empty destination' }
Expand-Archive -LiteralPath "$HOME\Downloads\Dental_Ecosystem_Backend_Modular.zip" -DestinationPath $new
Set-Location $new
Copy-Item -LiteralPath "$old\.env" -Destination .env
npm ci
npm run typecheck
npm test
npm run check:architecture
npm run check:openapi
```

If there is no local .env, copy .env.example to .env and complete the settings before npm ci. The postinstall script regenerates the Prisma client. Stop if any command fails. Never commit credentials.

Confirm TEST_DATABASE_URL points to a dedicated disposable test database whose name contains test. It must differ from DATABASE_URL and any shared or production database. Integration tests modify data. Only then run the following.

```powershell
npm run db:migrate:test
npm run test:integration
npm run dev
```

Stop the old development server first if it occupies port 4000. Open http://localhost:4000/api/docs and compare against your local workflows. No new development or production migration is required for this refactor. The two directories can still share database state. To roll back the application, stop the new server and resume the original one.

## File inventory

[moves.tsv](moves.tsv) lists 103 moves including tests and module guides. The former src/services/index.ts was split across the five module containers and src/platform/audit/container.ts. Shared validators now live in src/platform/validation. New entry points, contracts, checks and documentation are included. Keep pages/api, prisma, src/generated/prisma and tests/integration in place.

For a manual Git merge, review local changes first. Remove the following old folders only once their contents are accounted for and the folders are empty. No cleanup is needed in the extracted version.

- Under src — config, controllers, dtos, errors, lib, middleware, models, policies, repositories, services, types.
- Under tests/unit — config, controllers, docs, dtos, lib, middleware, models, policies, services.

## Verification against docs(2).zip

| Check | Before | After |
| --- | --- | --- |
| TypeScript | 13 diagnostics | 0 |
| Unit tests including route coverage | 305 passed | 305 passed |
| Integration tests | 24 passed | 24 passed |
| OpenAPI | 48 paths, 55 operations | Identical normalized document |
| Pages API files | 39 | Same paths |
| Prisma schema and seven migrations | Original | Byte-identical |
| Architecture | No dedicated check | Passed. Negative probes caught an alias import of a private repository, a forbidden dependency and a cycle. |

The initial type corrections preceded the module moves. Typecheck and unit tests ran throughout the move. Tests ran on Linux with Node 24 and the supplied Prisma client after npm ci --ignore-scripts. The isolated PostgreSQL 17.12 instance received all seven committed SQL migrations in order. Windows installation, production build and live frontend flows were not exercised.

The [OpenAPI baseline](api/openapi.baseline.json) uses recursively sorted object keys and preserves array order. SHA-256 is `d70d66158308c4262c64f764f6c1732f156fe81f4bcc708b31828cf35ac4ab20`. The comparison covers documented contracts. It cannot prove every runtime header, error, privacy rule or concurrent behavior. See [architecture](architecture.md) for exceptions and future extraction work.
