# ADR 0005: Evaluate Kysely and mysql2 for the MariaDB data layer

- **Status:** POC in progress; production package integration pending
- **Date:** 2026-11-29

## Context

The application has selected MariaDB 11.8.10 LTS for relational data and initial native vector search. The TypeScript API needs a maintained driver, type-safe query construction and versioned migrations. The schema needs MariaDB-specific DDL (including `VECTOR`, vector indexes and functions), so the migration/query system must preserve ordinary SQL rather than generate an incomplete database abstraction.

## Candidates reviewed

| Candidate | Licence | Fit | Decision |
|---|---|---|---|
| Kysely 0.29.9 | MIT | Typed SQL builder, native MySQL dialect using mysql2, built-in migrator and file provider | Preferred |
| mysql2 3.24.6 | MIT | TypeScript-capable MySQL-protocol driver with callback-style pool | Pair with Kysely |
| Drizzle ORM | Apache-2.0 | Strong TypeScript ORM and MySQL migrations, supports custom SQL migrations | Defer; additional schema abstraction not needed for the native-vector first pass |
| dbmate | MIT | MariaDB-compatible SQL migration CLI | Defer; duplicates Kysely's built-in migration responsibilities |
| MariaDB Connector/Node.js 3.5.5 | LGPL-2.1-or-later | Official driver with MariaDB-specific features | Revisit if a MariaDB-specific feature/benchmark warrants a custom Kysely adapter or direct-SQL layer |

## Decision

1. Evaluate **Kysely 0.29.9** with **mysql2 3.24.6** (callback-style pool) as the preferred TypeScript data-layer pair.
2. Use Kysely's built-in `MysqlDialect`, `FileMigrationProvider` and `Migrator`; keep versioned migration modules in the repository.
3. Use raw, parameterized SQL in migrations for MariaDB-specific features such as native vectors and vector indexes. Do not assume a generic schema generator fully represents MariaDB vector DDL.
4. Keep the database access package behind first-party repositories/services. HTTP handlers and domain modules must not manage raw pools directly.
5. Use explicit pool lifecycle and connection/readiness checks. Application startup must not report ready until required database checks succeed.
6. Keep application dependencies out of `apps/api/package.json` until the CI POC passes and the Windows-local compatibility is checked.

## Validation

The isolated POC at `poc/infrastructure/db-layer/` verifies:
- mysql2 callback pool connects to MariaDB 11.8.10.
- Kysely's MySQL dialect runs parameterized SQL.
- Kysely's FileMigrationProvider loads a migration from disk and the Migrator tracks/applies it.
- Typed relational SELECT works.
- MariaDB native `VECTOR` column, `VEC_FromText`, `VEC_DISTANCE_COSINE` and vector-index selection work through Kysely/mysql2.

The GitHub Actions job is `mariadb-kysely`. Production adoption requires successful CI, a local Windows/Docker run, and connection/readiness and error-lifecycle tests in the API.

## References

- Kysely 0.29.9: https://www.npmjs.com/package/kysely
- Kysely MySQL dialect: https://kysely.dev/docs/getting-started
- Kysely migration API: https://kysely.dev/docs/migrations
- mysql2: https://github.com/sidorares/node-mysql2
- MariaDB Connector/Node.js alternative: https://github.com/mariadb-corporation/mariadb-connector-nodejs
