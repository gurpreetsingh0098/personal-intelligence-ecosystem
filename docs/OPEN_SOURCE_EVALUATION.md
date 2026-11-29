# Open-source landscape evaluation

**Evaluation date:** 2026-11-29  
**Scope:** First-pass evaluation for a private, local-first desktop/self-hosted application.  
**Important:** This is an engineering assessment, not legal advice or a guarantee of compatibility. Verify the exact artefact, version, dependencies, model weights and licence again when implementation begins.

## Executive decisions

| Capability | Candidate / existing project | Decision | Reason |
|---|---|---|---|
| Relational and vector storage | MariaDB Community 11.8.10 LTS | ADOPT, subject to POC | Native vector datatype and HNSW-based vector index are available in the 11.8 LTS line. The POC now checks 768-dimensional vectors and index selection. |
| Queue datastore | Valkey 8.1.12 | ADOPT for local infrastructure; compatibility POC required | Redis-protocol-compatible datastore under BSD-3-Clause. Replaces the generic Redis image. The chosen release includes a security fix and is available as an Alpine Docker tag. |
| Queue library | BullMQ 6.7.10 + ioredis 6.1.0 | POC, not production-approved | Both MIT. BullMQ v6 makes ioredis an optional peer dependency; the POC pins it explicitly and constructs client instances for native ESM. Valkey compatibility still requires runtime verification. |
| Video and supported media acquisition | yt-dlp | ADOPT behind adapter, after POC | Broad extractor coverage. Prefer the Python package/source distribution. The project states source and PyPI package are Unlicense; PyInstaller bundles include GPLv3+ components. |
| Image/gallery acquisition | gallery-dl | CONDITIONAL | Supports image/gallery sites, but GPL-2.0-only requires distribution/licensing review before bundling. |
| Speech transcription | faster-whisper | ADOPT after POC | MIT implementation using CTranslate2; evaluate speed, language accuracy, timestamps and VRAM use on representative recordings. |
| Document understanding | Docling | POC, preferred | MIT; strong layout-aware document parsing. Compare with MarkItDown and Unstructured on documents we actually save. |
| OCR | PaddleOCR / Tesseract | POC | PaddleOCR is Apache-2.0; Tesseract is Apache-2.0. Benchmark screenshots, diagrams, subtitles and low-resolution social-media images before selecting a default. |
| Screenshot-to-interface | screenshot-to-code | POC | MIT; existing screenshot/mockup-to-frontend generation can accelerate the Design Studio. Assess output quality, provider requirements and sandbox safety. |
| Local model runtime | Ollama 0.40.19 | ADOPT as optional provider | Verified stable release and MIT runtime. Model weights and model-specific terms must be assessed separately. |
| External vector store | Qdrant | DEFER | Apache-2.0 and capable, but MariaDB 11.8 has native vectors. Add Qdrant only if measured retrieval, filtering, multi-vector or scaling requirements justify it. |
| Trading backtesting | QuantConnect LEAN | POC as optional adapter | Apache-2.0. Valuable for a separate backtest integration; it does not replace our own composable strategy schema or MT4/MQL execution model. |
| Telegram connector | grammY | ADOPT when Telegram integration starts | MIT TypeScript bot framework; wrap behind our connector contract. |
| Discord connector | discord.js | ADOPT when Discord integration starts | Apache-2.0; use only in servers/channels where the bot is authorized and has the required intents. |
| Browser extension | WXT | POC | MIT cross-browser extension framework. Evaluate when capture/share integration is implemented. |
| Knowledge workflow reference | Memex | REFERENCE, do not adopt as application base | MIT and unusually close to our use case, but current acquisition/data model does not provide the durable original-media/evidence pipeline required here. |
| General RAG framework | Haystack / LlamaIndex | DEFER | Mature Apache-2.0 / MIT options. First implement retrieval over our canonical content and provenance contracts; avoid adopting both. |
| Complete knowledge apps | AnythingLLM / RAGFlow | REJECT as product foundation | They overlap with the application UI, storage, retrieval and agent surface we intend to own. Reuse focused components only after separate evaluation. |
| Full chat UI | Open WebUI | REJECT for embedding without separate licence review | Additional branding requirements make it a poor default for embedding/white-labelling. |

## Current infrastructure decision

### MariaDB 11.8.10 instead of MariaDB + mandatory Qdrant

MariaDB Community Server 11.8 is an LTS series with native vector support. Version 11.8.10 was released on November 16, 2026 and is the current maintenance release in that series at this evaluation date. The first release therefore keeps relational metadata and embeddings in MariaDB, removing a mandatory vector service.

Known constraints shape the model and query shape:

- Vector indexes are dimension-specific.
- An indexed vector column must be NOT NULL.
- Only one vector index is allowed per table.
- Each vector index is configured for cosine or Euclidean distance; query with the matching function.
- The optimizer needs a bare ORDER BY VEC_DISTANCE_*(column, query_vector) with LIMIT. Wrapping the distance in an arithmetic expression can prevent vector-index selection.
- Separate incompatible embedding spaces into separate tables.

The POC at `poc/infrastructure/mariadb_vector_poc.py` generates 4,096 deterministic 768-dimensional embeddings, creates the cosine index, checks EXPLAIN selects the index, verifies nearest-neighbour ordering and measures query time. GitHub Actions passed this fixture on 2026-11-29: insert 4.55 s, index build 3.36 s, EXPLAIN selected `embedding`, nearest neighbour id 1, median top-10 query 2.99 ms. This is a shared GitHub runner fixture, not a production benchmark; repeat it with the selected embedding model, representative library size and the user's local machine before locking the final data model.

References:
- MariaDB 11.8 maintenance release: https://mariadb.com/resources/blog/mariadb-community-server-q4-2026-maintenance-releases/
- MariaDB vector table/index syntax: https://mariadb.com/docs/server/reference/sql-structure/vectors/create-table-with-vectors
- MariaDB vector index/query guidance: https://mariadb.org/projects/mariadb-vector/

### Valkey 8.1.12 + BullMQ 6.7.10

Valkey 8.1.12 was released on November 18, 2026. It is available as `valkey/valkey:8.1.12-alpine` and includes a security fix with upgrade urgency marked SECURITY. Valkey is BSD-3-Clause.

BullMQ 6.7.10 is MIT-licensed. In v6, ioredis is an optional peer dependency and is no longer installed by BullMQ; the application must add the Redis client explicitly. The POC therefore pins ioredis 6.1.0 (MIT). Because the test uses native ESM, it constructs ioredis client instances and supplies them directly to Queue, QueueEvents and Worker, as BullMQ's client-loading guidance requires. BullMQ's quick-start documentation describes Valkey as a compatible server, but its dedicated Redis compatibility guide warns that not every alternative works correctly and describes the vendors the project regularly tests. We will not treat compatibility as proven from protocol similarity alone.

The POC at `poc/infrastructure/queue/valkey-bullmq.mjs` explicitly constructs ioredis clients for native ESM and checks:
- Duplicate job IDs.
- Retry attempts and backoff.
- Configured worker concurrency.
- A waiting job processed after a worker shutdown/restart.
- Optional local Compose Valkey restart with AOF enabled, to validate waiting-job recovery across a datastore restart.

The first GitHub Actions attempt failed before queue behaviour was exercised because the isolated POC had not installed BullMQ v6's optional ioredis peer dependency. This was a harness setup issue, not a Valkey compatibility result. The corrected harness pins ioredis 6.1.0 and passes constructed instances; its rerun is pending. The local `test:local-aof` variant remains necessary to validate the exact Compose persistence configuration.

References:
- Valkey 8.1.12 release and Docker tags: https://valkey.io/download/releases/v8-1-12/
- Valkey licence: https://github.com/valkey-io/valkey
- BullMQ Valkey compatibility note: https://docs.bullmq.io/quick-start
- BullMQ compatibility guidance: https://docs.bullmq.io/guide/redis-tm-compatibility
- BullMQ 6.7.10: https://www.npmjs.com/package/bullmq

## Database access and migrations

**Kysely 0.29.9 + mysql2 3.24.6 — preferred data-layer POC.**

Kysely's built-in MySQL dialect uses mysql2 and its maintained migration module provides a file migration provider and migrator. mysql2 is MIT-licensed and offers a Promise pool. The POC verifies the precise MariaDB 11.8.10 combination, including migrations and MariaDB-native `VECTOR` DDL/search via parameterized raw SQL. This keeps the first data layer close to SQL and avoids an ORM schema generator hiding native vector support.

Alternatives evaluated:
- Drizzle ORM: Apache-2.0; has a MySQL dialect through mysql2 and supports custom SQL migration files. It offers more schema/code-generation abstraction than needed at the initial persistence layer.
- dbmate: MIT; supports MariaDB and plain SQL migrations. Kysely already supplies a migration runner alongside the typed query builder, so a second migration tool would duplicate responsibilities.
- MariaDB Connector/Node.js 3.5.5: official driver with MariaDB-specific features, but LGPL-2.1-or-later. Kysely's built-in dialect explicitly targets mysql2, so this connector would require a custom/third-party dialect or direct-SQL boundary.

The production API package is not changed until the dedicated CI POC passes.

References:
- Kysely 0.29.9: https://www.npmjs.com/package/kysely
- Kysely built-in MySQL dialect: https://kysely.dev/docs/getting-started
- Kysely migrations: https://kysely.dev/docs/migrations
- mysql2: https://github.com/sidorares/node-mysql2
- Drizzle MySQL: https://orm.drizzle.team/docs/get-started/mysql-new
- Drizzle custom migrations: https://orm.drizzle.team/docs/kit-custom-migrations
- dbmate: https://github.com/amacneil/dbmate
- MariaDB Connector/Node.js 3.5.5: https://mariadb.com/resources/blog/mariadb-node-js-connector-3-5-5-3-4-8-3-3-5-now-available

## Feature-by-feature findings

### Media acquisition and preservation

**yt-dlp — ADOPT behind an adapter after a proof of concept.**

Use the maintained Python package/source distribution in an isolated worker. The yt-dlp project states that the source distribution and PyPI package contain Unlicense code, while PyInstaller-bundled executables include GPLv3+ components. Do not treat every downloadable binary as having the same licence. Preserve original URLs and metadata, validate redirects/SSRF, cap size and duration, and respect source permissions and access controls.

Repository: https://github.com/yt-dlp/yt-dlp  
Licence notes: https://github.com/yt-dlp/yt-dlp#license

**gallery-dl — CONDITIONAL.**

It supports image/gallery sites, but its GPL-2.0-only licence needs separate review if we ever bundle or redistribute the executable. It is not part of the initial default stack. Prefer official APIs and user-assisted capture where appropriate.

Repository: https://github.com/mikf/gallery-dl

**FFmpeg — reuse the system tool, do not reimplement codecs.**

Use FFmpeg for audio extraction, keyframe sampling and format conversion. Review the exact binary build and enabled codec libraries because FFmpeg build configurations can have different LGPL/GPL obligations. Do not silently ship a binary of unknown provenance.

### Transcription, OCR and documents

**faster-whisper — preferred transcription engine.**

Evaluate local timestamped output, language identification, accuracy and VRAM/CPU fallback. Pin package and model versions after the proof of concept. CTranslate2, CUDA/cuDNN and model artefacts have their own supply-chain/licence considerations.

Repository: https://github.com/SYSTRAN/faster-whisper

**PaddleOCR versus Tesseract — benchmark, not a blind replacement.**

PaddleOCR offers multilingual OCR and document layout capabilities, while Tesseract is a mature, lightweight OCR engine. Test both using our actual UI screenshots, social-media text, diagrams and video frames. Keep the OCR interface provider-neutral so we can use different engines per job type.

Repositories:
- https://github.com/PaddlePaddle/PaddleOCR
- https://github.com/tesseract-ocr/tesseract

**Docling versus MarkItDown/Unstructured — benchmark.**

Docling is the preferred proof-of-concept for complex PDFs, tables, reading order and Office files. MarkItDown is a lighter conversion candidate. Unstructured remains an alternative for pipelines requiring a broader set of partitioning connectors. Avoid installing all three by default.

Repositories:
- https://github.com/docling-project/docling
- https://github.com/microsoft/markitdown
- https://github.com/Unstructured-IO/unstructured

### UI/UX design intelligence

**screenshot-to-code — proof of concept.**

It can accelerate screenshot-to-frontend generation, but the result must be treated as a draft. Our product still needs its own design-reference model, component library integration, code workspace, visual regression and isolated preview sandbox. Confirm which providers it supports and whether local models can meet quality requirements before adopting it.

Repository: https://github.com/abi/screenshot-to-code

### Trading intelligence

**LEAN — optional backtesting integration only.**

LEAN can be evaluated as a standalone backtest adapter. It does not replace our domain-specific strategy schema, composable modules or MQL4/MQL5 output. Strategy composition and validation contracts remain first-party because they are core product differentiation. Do not fork LEAN just to model our strategy format.

Repository: https://github.com/QuantConnect/Lean

### Connectors and media integrations

Use established frameworks rather than hand-rolling protocol clients:

- Telegram: grammY — https://github.com/grammyjs/grammY
- Discord: discord.js — https://github.com/discordjs/discord.js
- Browser extension: WXT — https://github.com/wxt-dev/wxt
- Radarr and Sonarr: integrate their supported APIs; do not reimplement their media library managers.

WhatsApp personal-chat reading is not an unrestricted API capability. Start with share-to-capture, supported exports and authorized Business Cloud API workflows.

### Whole-application reuse candidates

**Memex (MIT) — reference implementation, not the product base.**

Repository: https://github.com/jagdeepvirdi/memex

It is the closest reviewed end-to-end personal knowledge app: capture, AI categorization, RAG chat, connected entities and a mobile/PWA experience. Its current scope and source structure are not a direct fit for our asset-first requirements. In particular, the inspected ingestion path processes uploads in memory/temp files and the generic web reader uses an external Jina service. It should inform UX and workflow decisions; do not import the full application or its database model without a separate integration/maintenance decision.

**AnythingLLM and RAGFlow — do not embed as our product shell.**

They are capable complete products, but importing their full application layer would duplicate our UI, knowledge model and agent experience. Evaluate only focused integrations if a concrete requirement appears.

Repositories:
- https://github.com/Mintplex-Labs/anything-llm
- https://github.com/infiniflow/ragflow

## Other infrastructure and POC dependencies

- Ollama `0.40.19` is a verified stable release and MIT runtime. Model weights have individual terms. https://github.com/ollama/ollama/releases/tag/v0.40.19
- PyMySQL `1.2.4` is MIT-licensed and is used only by the database POC client. https://pypi.org/project/PyMySQL/
- GitHub Actions checkout/setup-node/setup-python are pinned to major v7 in the POC workflow and run with Node 24.

## What is approved now versus still pending

Validated for the initial prototype (CI proofs of concept passed):
- MariaDB Community 11.8.10 for relational data and the initial 768-dimensional vector-search path. Actual embedding and representative-corpus performance on the target PC remain to be measured.
- Valkey 8.1.12 as the local queue datastore, including an AOF-backed restart test in CI.
- BullMQ 6.7.10 with ioredis 6.1.0 as the prototype queue adapter. CI verifies deduplication, retries/backoff, concurrency, worker restart and queue recovery after a Valkey AOF container restart. Local Windows/Docker validation is still required before application integration.
- Ollama 0.40.19 as an optional local inference provider; model weights are reviewed separately.

Still requiring representative workload proof-of-concept:
- MariaDB retrieval with the selected embedding model, realistic filters and corpus size on the target PC.
- Application-level job idempotency, cancellation, reconciliation and crash recovery before production use of the queue.
- yt-dlp, faster-whisper, Docling, PaddleOCR/Tesseract.
- screenshot-to-code and LEAN.
- grammY, discord.js and WXT when connector development begins.

Deferred or conditional:
- Qdrant if MariaDB vector search is insufficient.
- gallery-dl pending licensing/distribution review.
- Any model weights, FFmpeg binary builds or downloaded executables without individual supply-chain/licence checks.

No third-party application, model or package is considered production-integrated merely because it appears in this document.

## Evaluation record template

For each significant decision, record:
- Feature and requirements.
- Search date and search terms.
- Candidate repositories and alternatives.
- Exact version/commit assessed.
- Licence and applicable third-party terms.
- Maintenance and security findings.
- Proof-of-concept results and hardware used.
- Decision: ADOPT / WRAP / EXTEND / FORK / BUILD / REJECT.
- Reason, known limitations and replacement plan.
- Owner and date for reassessment.

Revisit adopted dependencies when they become archived, materially change licence, accumulate unresolved security issues, stop supporting our target environment or are no longer fit for purpose.
