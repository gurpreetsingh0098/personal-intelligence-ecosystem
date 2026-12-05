# Personal Intelligence Ecosystem

> Working repository name. The public product brand is intentionally undecided.

A local-first personal intelligence platform for capturing information from social platforms, messages, websites and files; understanding it with multimodal AI; connecting it to a durable knowledge base; and turning it into useful projects and controlled actions.

Before starting or continuing development in a new conversation, follow [the persistent development continuity protocol](docs/DEVELOPMENT-CONTINUITY.md), reconcile the [current development checkpoint](docs/DEVELOPMENT-CHECKPOINT.md), and then follow the [canonical roadmap](docs/ROADMAP.md).

## Product principles

- **Local-first ownership:** original files and the primary knowledge store remain under the user's control.
- **One canonical content model:** all connectors map into a shared content and asset model.
- **Evidence before conclusions:** AI extractions retain source references, timestamps and confidence/uncertainty.
- **Separate capture, understanding and action:** acquisition must not imply permission to execute an action.
- **Modular domain workspaces:** design, trading, media and research share the same foundation without sharing domain-specific business logic.
- **Reuse before reinventing:** evaluate maintained open-source projects before implementing a feature ourselves.
- **Replaceable infrastructure:** integrations, models and processing services sit behind explicit contracts.
- **Safe by default:** treat external content as untrusted data, restrict network access and require approval for consequential actions.

## Current workspaces

- **Inbox:** capture URL/text items, inspect content and source provenance, upload/verify local assets, and extract permitted webpage content.
- **Creators:** manage attributed creator identities, local follow state, labels and collections.
- **Activity:** inspect durable processing-job outcomes over 24 hours, 7 days or 30 days; filter/search job history, inspect ordered state events, retry failed webpage extractions and cancel queued jobs.

The Activity workspace is backed by MariaDB job records and event history. Webpage extraction is still executed synchronously by the API in this phase; the Activity UI does not claim live background progress. BullMQ/Valkey worker activation remains gated on the local Docker Desktop validation in ADR 0004.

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
      DEVELOPMENT_TOOLKIT.md
      BROWSER_QA.md
      PUBLIC_RELEASE_CHECKLIST.md
      ROADMAP.md
      SECURITY.md
      decisions/           Architecture decision records

## Getting started

### Recommended: Docker deployment

Docker Desktop with Docker Compose v2 is the only required runtime for the full application. Node.js and Python do not need to be installed on the host.

Create the environment file once:

    Copy-Item infra/.env.example infra/.env

Edit `infra/.env` and replace the example MariaDB passwords. On an existing installation, keep the same database name, user and password values already associated with the database volume.

From the repository root, build and start the application:

    docker compose --env-file infra/.env up -d --build --wait

Open the app at **http://127.0.0.1:8080**. Compose starts MariaDB, applies pending migrations, waits for API readiness, and then starts the web entry point. The API, processor and database are not published as host ports. The API and MariaDB share the internal backend network; the API and processor use a separate internal-only network, and only the processor also joins the outbound bridge for user-requested public webpage extraction.

Useful operations:

    docker compose --env-file infra/.env ps
    docker compose --env-file infra/.env logs -f api
    docker compose --env-file infra/.env down

The normal `down` command stops/removes containers and networks but leaves named data volumes. **Do not use `down --volumes` or `down -v`** unless you explicitly intend to destroy all persistent database, asset, queue and model data.

#### Existing native-development installation

The full stack deliberately reuses the existing MariaDB volume name `personal-intelligence_mariadb_data`. A database volume must never be mounted by both the old infrastructure container and the full application container at the same time.

Before the first full-stack start on a machine that has the old infrastructure Compose project running:

1. Stop the host-native API process.
2. Back up the database and any files under `.data/assets`.
3. Stop the old infrastructure containers without removing volumes:

       docker compose --env-file infra/.env -f infra/docker-compose.yml stop mariadb valkey

4. If `.data/assets` contains existing objects, copy them into the new asset volume before starting the full app. In PowerShell, from the repository root:

       docker volume create personal-intelligence_asset_data
       docker create --name pie-assets-migration --volume personal-intelligence_asset_data:/destination alpine:3.22
       docker cp .\.data\assets\. pie-assets-migration:/destination/
       docker rm pie-assets-migration

   Skip this copy when the native asset directory does not exist or is empty. Verify the backup and copy before starting the containerized API; the new named volume is separate from the old host directory and is not populated automatically.

The full stack uses the same MariaDB volume, but stores new assets in `personal-intelligence_asset_data`. Keep the old `infra/.env` file and its database credentials.

#### Optional infrastructure profiles

Valkey is available with the `queue` profile; the app does not yet enqueue or process application jobs through it:

    docker compose --env-file infra/.env --profile queue up -d

Ollama is available with the `local-ai` profile; the application does not yet have an integrated model-provider call path:

    docker compose --env-file infra/.env --profile local-ai up -d

These profiles add their containers and persistent volumes. They do not imply that queue workers or model-powered features are implemented.

#### Linux server or NAS

The default binding is loopback-only. To allow access from another device on a trusted private network, set the following in `infra/.env`:

    APP_BIND_ADDRESS=0.0.0.0
    APP_PORT=8080
    APP_ORIGIN=http://your-server-hostname:8080

Restrict the port with the host firewall and use a private LAN or VPN. **Do not expose this application directly to the public internet**: authentication, authorization, quotas and abuse controls are not implemented yet. For internet-facing access, first put it behind a properly configured authenticated reverse proxy/VPN and complete the application security work.

Back up MariaDB and the asset volume together. A database backup without the corresponding asset files (or vice versa) is not a complete application backup. Follow the [paired backup and restore procedure](docs/DEPLOYMENT_BACKUP_RESTORE.md); automated scheduling, encrypted retention and a manual target-machine restore drill remain future work.

### Host-native development

The infrastructure-only Compose file remains available for contributors who want to run Node.js and Python directly on the host. Do not run it at the same time as the full root Compose stack because both use the same MariaDB data volume.

If the full app is running, stop it first:

    docker compose --env-file infra/.env down

Start the infrastructure dependencies:

    docker compose --env-file infra/.env -f infra/docker-compose.yml up -d

Install JavaScript dependencies from the repository root:

    npm ci

Open separate terminals for the web app and API:

    npm run dev:web

    npm run dev:api

The Vite development server proxies `/api` and `/health` requests to `http://127.0.0.1:3001` by default. Set `API_PROXY_TARGET` in the web workspace environment when the local API runs elsewhere. For a deployment where the browser reaches a separately hosted API, set `VITE_API_BASE_URL` to that API's origin. The API's `WEB_ORIGIN` must allow the browser origin when a same-origin reverse proxy is not used.

The API exposes `/health/live` and `/health/ready`; readiness checks the MariaDB connection. The Inbox uses `POST /api/captures`, `GET /api/inbox?limit=50`, and `GET /api/inbox/:id`. Saved HTTP(S) links can be explicitly extracted with `POST /api/inbox/:id/extract`; each extraction is stored with its requested/final URL, extractor version, timestamp and SHA-256 digest. Asset uploads use `POST /api/inbox/:contentId/assets`; downloads and verification use `GET /api/assets/:assetId/download` and `POST /api/assets/:assetId/verify`.

Start the Python processing service:

    cd services/processor
    python -m venv .venv
    .\.venv\Scripts\Activate.ps1
    python -m pip install -e ".[dev]"
    uvicorn processor.main:app --reload --port 8100

## Endpoints

| Service | Docker deployment | Host-native development |
|---|---|---|
| Web | http://127.0.0.1:8080 | http://127.0.0.1:5173 |
| API | Same-origin via `/api` and `/health`; not published separately | http://127.0.0.1:3001 |
| Processor | Internal only; health endpoints only | http://127.0.0.1:8100 |
| MariaDB | Internal only | 127.0.0.1:3307 |
| Valkey | Optional `queue` profile; internal only | 127.0.0.1:6379 |
| Ollama | Optional `local-ai` profile | http://127.0.0.1:11434 |

## Asset storage diagnostics and orphan review

After configuring `infra/.env`, starting MariaDB and applying pending migrations, run the bounded read-only reconciliation report:

    npm run migrate --workspace @pie/api
    npm run assets:reconcile --workspace @pie/api -- --limit=1000

The reconciliation command compares valid content-addressed objects with distinct `assets.storage_key` references. It reports unreferenced object candidates only when the reference scan is complete, metadata references whose files are missing, and malformed storage keys. It does not change files or database rows.

The durable orphan-candidate journal and grace-period preview are separate, explicit steps:

    npm run assets:gc --workspace @pie/api -- --mode observe --limit=1000
    npm run assets:gc --workspace @pie/api -- --mode dry-run --grace-days=7 --limit=1000

`observe` is the only mode that writes data. It records first-seen and last-seen timestamps in MariaDB's `asset_gc_candidates` table for objects that are still present and have no `assets` reference while the per-object lock is held. Repeated observations preserve `first_seen_at`; uploads reset the candidate age and clear the row when their reference is committed.

`dry-run` is the default mode. It reads the journal, rechecks the object and MariaDB reference under the same per-object lock, and reports candidates whose first-seen time has passed the grace period. It does not modify the journal, asset rows or files. `plannedRemovals` is a preview only. There is deliberately no `--delete` option or destructive code path.

Both modes are bounded by `--limit`, `--max-seconds` and `--lock-timeout-seconds`. Exit code 2 means the report is incomplete; exit code 1 means an error. Resolve incomplete coverage or lock timeouts before relying on the report.

All processes sharing an asset root must use the same MariaDB server and database/schema as the authoritative `assets` reference set. A future collector must use the same per-object lock and re-query every reference immediately before unlinking. Windows NTFS and Docker Desktop bind-mount/named-volume durability, process-termination tests, and the destructive collector are still outstanding; automatic cleanup remains disabled.
## Quality checks

The root workspace uses Biome 2.6.9 for TypeScript/JavaScript linting and formatting. The Python processor uses Ruff 0.17.6. GitHub Actions runs these checks together with TypeScript API/web and shared-contract typechecks, production builds, Python health tests and Docker Compose image builds, startup health gates and HTTP smoke tests. All four permanent CI jobs passed in [run 46358524267](https://github.com/gurpreetsingh0098/personal-intelligence-ecosystem/actions/runs/46358524267) on November 30, 2026. Its Compose job also completed the paired MariaDB/asset-volume backup and restore test, including metadata/checksum verification and a byte-for-byte file download. Manual target-machine restore and NAS validation remain separate acceptance steps.

The asset-lock and non-destructive orphan-journal implementation passed [GitHub Actions run 46336473394](https://github.com/gurpreetsingh0098/personal-intelligence-ecosystem/actions/runs/46336473394) on commit `d2c46d2e86478eddccad70064bdd8c065b122ac3`: 19 MariaDB-backed integration tests, 11 asset-store unit tests and 5 CLI tests passed (35 total), along with Biome lint/format, TypeScript API/web/contracts typechecks and builds, Python Ruff/tests and Docker Compose validation. Destructive collection is not implemented.

The npm v3 workspace lockfile is committed (344 package entries). Use npm ci for reproducible installs. The Inbox UI slice adds no runtime dependencies, so the lockfile does not change.

## Proof-of-concept tests

See [Infrastructure POCs](poc/infrastructure/README.md) for reproducible MariaDB vector, mysql2/Kysely data-layer, and BullMQ/Valkey tests. These are isolated tests and do not install candidate queue or database clients into the production application.

## Documentation

- [Architecture](docs/ARCHITECTURE.md)
- [Data model](docs/DATA_MODEL.md)
- [Open-source adoption policy](docs/OPEN_SOURCE_ADOPTION.md)
- [Open-source landscape evaluation](docs/OPEN_SOURCE_EVALUATION.md)
- [Curated AI development toolkit and skill routing](docs/DEVELOPMENT_TOOLKIT.md)
- [Browser QA, responsive inspection and visual testing](docs/BROWSER_QA.md)
- [Public-release checklist](docs/PUBLIC_RELEASE_CHECKLIST.md)
- [Contributing](CONTRIBUTING.md)
- [Roadmap](docs/ROADMAP.md)
- [Security model](docs/SECURITY.md)
- [Architecture decisions](docs/decisions/)
- [Docker-first runtime decision](docs/decisions/0009-docker-first-runtime.md)
- [Deployment backup and restore procedure](docs/DEPLOYMENT_BACKUP_RESTORE.md)
- [Paired backup/restore decision](docs/decisions/0010-paired-backup-restore.md)
- [Creator identity and content attribution decision](docs/decisions/0012-creator-identity-intelligence.md)
- [Creator following and automatic content monitoring decision](docs/decisions/0013-creator-following-and-monitoring.md)
- [Docker runtime implementation plan](docs/superpowers/plans/2026-11-30-docker-first-runtime.md)
- [Development rules](AGENTS.md)
- [Asset GC journal design](docs/superpowers/specs/2026-11-30-asset-gc-journal-design.md)
- [Asset GC journal implementation plan](docs/superpowers/plans/2026-11-30-asset-gc-journal.md)

## Development status

The first capture/inbox vertical slice includes URL/text capture, canonical URL deduplication, idempotency keys, source provenance, an API-backed Inbox, client-side filtering over the 50 most recent records, a content-detail pane with source history, and explicit public webpage extraction using Trafilatura behind bounded SSRF-aware fetching. Users can attach bounded local files, preserve exact original bytes in a SHA-256 content-addressed store, download them as non-inline attachments, and explicitly verify checksums. Upload publication and metadata persistence are serialized by a per-object MariaDB lock, and the latest lifecycle test run passed 25 API/storage tests. Windows Docker Desktop upload persistence across API restart and container recreation was manually reported successful on 2026-11-30; host reboot/crash recovery, target NAS durability and restore drills remain open. Grace-period reference-aware orphan collection, malware scanning, authentication/authorization and safe remote exposure also remain open. Creator accounts, profile snapshots and evidence-backed content attribution are designed in [ADR 0012](docs/decisions/0012-creator-identity-intelligence.md). Local creator following, pause/resume, watchlist views and creator labels are implemented. Automatic content monitoring remains deferred as documented in [ADR 0013](docs/decisions/0013-creator-following-and-monitoring.md). External platform extraction, background processing, media understanding, full-library search, chat, agents and specialized workspaces remain future work. Infrastructure CI proofs have passed for MariaDB native vectors, Kysely/mysql2 migrations and BullMQ/Valkey AOF recovery; representative workload benchmarks remain outstanding.

## Brand status

The repository uses a neutral technical name until product naming and trademark/domain clearance are complete. Do not introduce a provisional brand into package names, database identifiers or stable APIs.

## License

Project code and documentation are licensed under the MIT License. See [LICENSE](LICENSE). Third-party dependencies, containers, model weights, datasets, media, external services and other separately supplied materials remain subject to their own licenses and terms; this repository license does not relicense them.
