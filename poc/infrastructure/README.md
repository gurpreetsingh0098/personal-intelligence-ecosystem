# Infrastructure proof of concepts

These tests validate the two infrastructure choices that should be settled before application persistence and job processing are implemented. They are isolated from the production application packages.

## Prerequisites

- Docker Desktop with Docker Compose.
- Node.js 24 and npm.
- Python 3.11+.

## 1. Start MariaDB and Valkey

From the repository root:

```powershell
Copy-Item infra/.env.example infra/.env
```

Set strong local values for `MARIADB_PASSWORD` and `MARIADB_ROOT_PASSWORD` in `infra/.env`, then start only the required services:

```powershell
docker compose --env-file infra/.env -f infra/docker-compose.yml up -d mariadb valkey
docker compose --env-file infra/.env -f infra/docker-compose.yml ps
```

The MariaDB and Valkey ports bind to loopback by default. Do not expose them on your LAN for this test.

## 2. MariaDB native vector search

The POC uses PyMySQL 1.2.4 (MIT, POC-only) as a lightweight test client. It does not add a production application dependency.

```powershell
python -m venv .venv-poc
.\.venv-poc\Scripts\Activate.ps1
python -m pip install -r poc/infrastructure/requirements.txt
python poc/infrastructure/mariadb_vector_poc.py
```

The script:

1. Connects using `infra/.env` (process environment variables override it).
2. Creates a disposable table with a 768-dimensional `VECTOR` column.
3. Inserts 4,096 deterministic normalized vectors.
4. Builds a cosine VECTOR index.
5. runs `EXPLAIN` against the documented indexed top-K query shape.
6. Verifies the expected nearest neighbour and reports a median query time.
7. Drops the POC table unless `--keep-table` is supplied.

You can change the row count with `--rows 8192` (allowed range 1,024–20,000). The script fails if MariaDB does not select the expected vector index or returns the wrong nearest neighbour. Keep the table only when you need to inspect it manually.

To override connection settings, set `MARIADB_HOST`, `MARIADB_PORT`, `MARIADB_USER`, `MARIADB_PASSWORD` and `MARIADB_DATABASE` in the process environment. Defaults match the local Compose template.

## 3. BullMQ with Valkey

BullMQ 6.7.10 (MIT) is pinned in this isolated POC package. The BullMQ documentation describes Valkey as a compatible server, while its dedicated Redis-compatibility guidance warns that not all alternatives are routinely tested. We therefore require this runtime check before treating the combination as approved.

```powershell
Push-Location poc/infrastructure/queue
npm install --ignore-scripts --no-audit --no-fund
npm test
Pop-Location
```

The test covers:

- Duplicate job ID handling.
- Retry attempts and fixed backoff.
- Worker concurrency ceiling.
- Graceful worker shutdown and processing of a waiting job after a new worker starts.

### Optional full Valkey AOF restart test

The local Compose service enables append-only persistence. To verify a waiting job survives an actual Valkey container restart:

```powershell
Push-Location poc/infrastructure/queue
npm run test:local-aof
Pop-Location
```

This command restarts the local Compose `valkey` service. Run it only when the POC Compose stack is the intended local test instance.

## Automated runtime checks

The GitHub Actions workflow `.github/workflows/infrastructure-poc.yml` runs the MariaDB vector and BullMQ/Valkey checks against pinned service images on GitHub-hosted runners. That verifies basic compatibility in CI; the optional local AOF restart test is still required to validate the exact Compose persistence configuration.

## Current status

The harness is committed, but runtime results are **pending** until the GitHub Actions workflow has executed. Adding a candidate or a test script does not mean the component is production-approved. Results and follow-up decisions will be recorded in `docs/OPEN_SOURCE_EVALUATION.md` and ADR 0004.
