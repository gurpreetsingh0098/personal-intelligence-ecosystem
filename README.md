# Personal Intelligence Ecosystem

> Working repository name. The public product brand is intentionally undecided.

A local-first personal intelligence platform for capturing information from social platforms, messages, websites and files; understanding it with multimodal AI; connecting it to a durable knowledge base; and turning it into useful projects and controlled actions.

## Product principles

- **Local-first ownership:** original files and the primary knowledge store remain under the user's control.
- **One canonical content model:** all connectors map into a shared content and asset model.
- **Evidence before conclusions:** AI extractions retain source references, timestamps and confidence/uncertainty.
- **Separate capture, understanding and action:** acquisition must not imply permission to execute an action.
- **Modular domain workspaces:** design, trading, media and research share the same foundation without sharing domain-specific business logic.
- **Reuse before reinventing:** evaluate maintained open-source projects before implementing a feature ourselves.
- **Replaceable infrastructure:** integrations, models and processing services sit behind explicit contracts.
- **Safe by default:** treat external content as untrusted data, restrict network access and require approval for consequential actions.

## Initial architecture

| Area | Initial choice | Responsibility |
|---|---|---|
| Web application | React, TypeScript, Vite | Inbox, library, workspaces and review experience |
| Application API | Node.js, TypeScript, Express | Application use cases, auth boundary, persistence and orchestration |
| Shared contracts | TypeScript + Zod | Validated API and job payloads |
| Processing service | Python, FastAPI | Media, OCR, transcription, vision and document processing |
| Relational and vector storage | MariaDB 11.8 LTS | Source of truth, full-text search and initial vector retrieval |
| Job datastore | Valkey | Queue coordination and transient job state |
| Queue library | BullMQ 6.7.10 + ioredis 6.1.0 | Prototype queue adapter; CI POC passed, local Windows validation pending |
| Local inference | Ollama (optional) | Local language and vision model runtime |
| Original assets | Local filesystem | Original media and derived artifacts, addressed by stable asset IDs |

MariaDB 11.8.10 is selected for the initial relational and vector-search layer. Qdrant is not a mandatory first-release service; it remains a fallback if benchmarks justify it. Valkey 8.1.12 replaces the generic Redis image. BullMQ 6.7.10 + ioredis 6.1.0 passed CI tests for retries, deduplication, concurrency and Valkey AOF restart recovery; application integration remains gated on local Windows validation and application-level idempotency tests.

This is a **modular monolith with a separately deployable processing service**, not a microservices-first system. Keep the initial number of moving parts low.

## Repository layout

    apps/
      api/                 Node.js application API
      web/                 React web application
    packages/
      contracts/           Shared schemas and API/job contracts
    services/
      processor/           Python media and AI processing service
    infra/
      docker-compose.yml   Local infrastructure dependencies
      .env.example         Local environment template
      mariadb/             Optional first-boot database scripts
    poc/
      infrastructure/      Disposable infrastructure proofs of concept
    docs/
      ARCHITECTURE.md
      DATA_MODEL.md
      OPEN_SOURCE_ADOPTION.md
      OPEN_SOURCE_EVALUATION.md
      ROADMAP.md
      SECURITY.md
      decisions/           Architecture decision records

## Getting started

### Prerequisites

- Node.js 24 or a currently supported Node.js LTS release compatible with the project configuration.
- npm.
- Python 3.11+.
- Docker Desktop with Docker Compose.

### 1. Configure local infrastructure

Copy the environment template:

    Copy-Item infra/.env.example infra/.env

Review infra/.env and replace the example database passwords. Then start the infrastructure:

    docker compose --env-file infra/.env -f infra/docker-compose.yml up -d

Ollama is optional and uses the local-ai Compose profile:

    docker compose --env-file infra/.env -f infra/docker-compose.yml --profile local-ai up -d

For GPU acceleration on Windows, prefer a native Ollama installation on the host and configure the application to connect to it. The Docker profile is an optional alternative and is not configured for GPU passthrough by default.

### 2. Install JavaScript dependencies

From the repository root:

    npm ci

### 3. Start the web application and API

Open separate terminals:

    npm run dev:web

    npm run dev:api

The Vite development server proxies /api and /health requests to http://127.0.0.1:3001 by default. Set API_PROXY_TARGET in the web workspace environment when the local API runs elsewhere. For a deployment where the browser reaches a separately hosted API, set VITE_API_BASE_URL to that API's origin. The API's WEB_ORIGIN must allow the browser origin when a same-origin reverse proxy is not used.

The API exposes /health/live and /health/ready; readiness checks the MariaDB connection. The Inbox uses POST /api/captures, GET /api/inbox?limit=50, and GET /api/inbox/:id. Local asset endpoints accept raw bytes at POST /api/inbox/:contentId/assets, download an asset at GET /api/assets/:assetId/download, and verify it at POST /api/assets/:assetId/verify.

### 4. Start the Python processing service

    cd services/processor
    python -m venv .venv
    .\.venv\Scripts\Activate.ps1
    python -m pip install -e ".[dev]"
    uvicorn processor.main:app --reload --port 8100

## Local endpoints

| Service | URL |
|---|---|
| Web | http://127.0.0.1:5173 |
| API | http://127.0.0.1:3001 |
| Processor | http://127.0.0.1:8100 |
| MariaDB | 127.0.0.1:3307 |
| Valkey | 127.0.0.1:6379 |
| Ollama (optional) | http://127.0.0.1:11434 |

## Asset storage diagnostics

After configuring `infra/.env` and starting MariaDB, run a bounded, read-only consistency report:

    npm run assets:reconcile --workspace @pie/api -- --limit=1000

The command compares valid content-addressed objects with distinct `assets.storage_key` references. It reports unreferenced object candidates only when the reference scan is complete, metadata references whose files are missing, and malformed storage keys. It does not modify files or database rows. The default limit is 1,000; the maximum is 10,000. Exit code 2 means the scan hit a configured bound and the report is incomplete. When reference coverage is incomplete, orphan candidates are suppressed rather than guessed. Increase the limit and run it again before drawing conclusions.

This remains a diagnostic, not a garbage collector. Upload publishers now stage and sync bytes first, then acquire a per-object MariaDB named lock before publishing the object and inserting its `assets` row. All processes sharing an asset root must use the same MariaDB server and database/schema. A collector and grace-period journal do not exist yet; any future collector must acquire the same lock and re-check all references before removal. Windows NTFS and Docker Desktop host-volume durability remain unvalidated, so destructive cleanup is disabled.

## Quality checks

The root workspace uses Biome 2.6.9 for TypeScript/JavaScript linting and formatting. The Python processor uses Ruff 0.17.6. GitHub Actions runs these checks together with TypeScript API/web and shared-contract typechecks, production builds, Python health tests and Docker Compose configuration validation.

The asset-lifecycle implementation was verified in [workflow run 46333025539](https://github.com/gurpreetsingh0098/personal-intelligence-ecosystem/actions/runs/46333025539) for commit `35922af1b3130df4e8ed10f0f35ea1dfbc984221`. The final PR-head verification, including lock acquisition error classification, passed in [workflow run 46333304333](https://github.com/gurpreetsingh0098/personal-intelligence-ecosystem/actions/runs/46333304333) for commit `5d9b910abd9c62e35082359063dc5a7edc9e1c27`. Both runs passed 25 API/storage tests, Biome lint/format, TypeScript typechecks/builds, Python checks and Docker Compose validation.

The npm v3 workspace lockfile is committed (344 package entries). Use npm ci for reproducible installs. The Inbox UI slice adds no runtime dependencies, so the lockfile does not change.

## Proof-of-concept tests

See [Infrastructure POCs](poc/infrastructure/README.md) for reproducible MariaDB vector, mysql2/Kysely data-layer, and BullMQ/Valkey tests. These are isolated tests and do not install candidate queue or database clients into the production application.

## Documentation

- [Architecture](docs/ARCHITECTURE.md)
- [Data model](docs/DATA_MODEL.md)
- [Open-source adoption policy](docs/OPEN_SOURCE_ADOPTION.md)
- [Open-source landscape evaluation](docs/OPEN_SOURCE_EVALUATION.md)
- [Roadmap](docs/ROADMAP.md)
- [Security model](docs/SECURITY.md)
- [Architecture decisions](docs/decisions/)
- [Development rules](AGENTS.md)

## Development status

The first capture/inbox vertical slice includes URL/text capture, canonical URL deduplication, idempotency keys, source provenance, an API-backed Inbox, client-side filtering over the 50 most recent records, and a content-detail pane with source history. Users can attach bounded local files, preserve exact original bytes in a SHA-256 content-addressed store, download them as non-inline attachments, and explicitly verify checksums. Upload publication and metadata persistence are serialized by a per-object MariaDB lock, and the latest lifecycle test run passed 25 API/storage tests. Windows/Docker host-volume durability, grace-period reference-aware orphan collection, malware scanning, authentication/authorization and exposure beyond localhost remain open. External platform extraction, background processing, media understanding, full-library search, chat, agents and specialized workspaces remain future work. Infrastructure CI proofs have passed for MariaDB native vectors, Kysely/mysql2 migrations and BullMQ/Valkey AOF recovery; representative workload benchmarks remain outstanding.

## Brand status

The repository uses a neutral technical name until product naming and trademark/domain clearance are complete. Do not introduce a provisional brand into package names, database identifiers or stable APIs.
