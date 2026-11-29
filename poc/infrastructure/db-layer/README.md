# MariaDB data-layer proof of concept

This isolated test evaluates the proposed TypeScript data layer before it is added to the production API workspace.

## Candidate stack

- MariaDB Community 11.8.10.
- mysql2 3.24.6 (MIT).
- Kysely 0.29.9 (MIT).
- Kysely's built-in `MysqlDialect`, `FileMigrationProvider` and `Migrator`.

Kysely's MySQL dialect uses mysql2. The POC verifies the exact combination against MariaDB rather than assuming MySQL wire-protocol compatibility is sufficient.

## Local execution

Start MariaDB using the root Compose configuration:

```powershell
Copy-Item infra/.env.example infra/.env
# Replace the example passwords in infra/.env.
docker compose --env-file infra/.env -f infra/docker-compose.yml up -d mariadb
```

Then run:

```powershell
Push-Location poc/infrastructure/db-layer
npm install --no-audit --no-fund
npm test
Pop-Location
```

The POC reads MariaDB settings from process environment variables first, then from `infra/.env`. Defaults match the root Compose stack.

## What it validates

1. Connect to MariaDB 11.8 through mysql2's Promise pool.
2. Construct Kysely's built-in MySQL dialect.
3. Load a migration module from disk using `FileMigrationProvider`.
4. Run the migration and persist migration history using Kysely's built-in `Migrator`.
5. Run a typed relational SELECT.
6. Execute parameterized raw SQL using `VEC_FromText` and `VEC_DISTANCE_COSINE`.
7. Verify `EXPLAIN` selects MariaDB's native vector index.
8. Remove the POC table and Kysely migration bookkeeping.

The migration uses raw SQL for MariaDB's `VECTOR(8)` column and vector index. This is deliberate: the product uses MariaDB-specific vector functionality, and migrations must express exact server-native DDL without an ORM schema generator rewriting or hiding it.

## Why Kysely + mysql2

- Both projects use MIT licences.
- mysql2 is a maintained TypeScript-capable Node.js driver with a Promise API.
- Kysely provides typed SQL construction, a maintained MySQL dialect and a built-in migration runner.
- Its file migration provider supports JavaScript/TypeScript modules; native ESM imports use `pathToFileURL` so the migration loader is compatible with Windows paths.
- Raw SQL remains available for native vector operations and MariaDB-specific DDL.

Alternatives considered:
- **MariaDB Connector/Node.js 3.5.5:** official MariaDB driver with MariaDB-specific features, but LGPL-2.1-or-later. Kysely's built-in dialect explicitly uses mysql2, so this driver would require a custom/third-party dialect or a direct-SQL boundary.
- **Drizzle ORM:** Apache-2.0, supports MySQL through mysql2 and custom SQL migration files. It adds a schema/code-generation layer that is not necessary for the first persistence layer.
- **dbmate:** MIT and supports MariaDB SQL migrations. It would duplicate responsibilities because Kysely already provides a migration runner.

## Current status

The harness is committed and configured in GitHub Actions. Runtime result is pending until the workflow finishes. Passing this test establishes prototype compatibility, not yet production validation for pooling limits, connection/readiness handling, high-volume queries, or API-level error handling.
