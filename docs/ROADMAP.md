# Development roadmap

## Phase 0 — Repository and architecture foundation

- [x] Create initial repository scaffold.
- [x] Document product principles and system boundaries.
- [x] Add local infrastructure template.
- [x] Make open-source landscape research mandatory before feature implementation.
- [x] Complete the first-pass reuse evaluation and record build-versus-reuse decisions.
- [x] Select MariaDB 11.8 LTS native vector search for the initial vector layer; defer Qdrant pending benchmarks.
- [x] Replace the Redis image with Valkey; select BullMQ as the preferred queue library for the prototype.
- [x] Add repeatable MariaDB vector and BullMQ/Valkey proof-of-concept harnesses.
- [x] Execute and review both GitHub Actions POC jobs.
- [x] Add and pass the CI Valkey AOF container-restart recovery test.
- [ ] Run the local MariaDB vector and Valkey AOF smoke tests in Windows Docker Desktop.
- [ ] Benchmark transcription, OCR and document extraction candidates on representative files and target GPU.
- [ ] Validate screenshot-to-code prototype quality and safe preview isolation.
- [x] Complete the Kysely + mysql2 MariaDB CI POC (migration, typed query and native vector search).\n- [ ] Run the Kysely/MariaDB POC locally on Windows/Docker Desktop and validate connection/readiness lifecycle before integrating it into apps/api.
- [x] Add main application CI for TypeScript lint/format/typecheck/build, Python lint/format/tests and Docker Compose validation.\n- [ ] Generate and commit the application npm lockfile, then switch CI from `npm install` to `npm ci`.
- [ ] Add local secret/configuration validation and setup verification.

## Phase 1 — Capture and library vertical slice

- [ ] Implement capture API and idempotency.
- [ ] Create MariaDB schema and migration runner.
- [ ] Build inbox and content detail UI.
- [ ] Implement local asset storage and checksum verification.
- [ ] Integrate permitted web-page extraction behind an adapter.
- [ ] Integrate yt-dlp behind a restricted media acquisition adapter after licence and runtime review.
- [ ] Integrate BullMQ/Valkey behind the first-party JobQueue interface after local Windows validation; keep handlers idempotent and durable job state in MariaDB.
- [ ] Implement a durable job lifecycle and processing progress UI.
- [ ] Implement full-text search and tags/collections.
- [ ] Add a grounded chat flow over one content item.
- [ ] Add native MariaDB vector search after its POC; do not add Qdrant unless the benchmark requires it.

**Acceptance:** capture a URL, preserve its source and accessible assets locally, inspect processing stages, search it, and ask questions with citations to source evidence.

## Phase 2 — Multimodal understanding

- [ ] Add faster-whisper transcription and timestamped segments after accuracy/performance evaluation.
- [ ] Add image OCR and vision analysis; compare PaddleOCR and Tesseract.
- [ ] Add video frame sampling and frame-to-transcript alignment.
- [ ] Evaluate Docling against lighter document parsers for PDFs, DOCX, PPTX and tables.
- [ ] Add classification and structured extraction schemas.
- [ ] Add provenance, review and reprocessing controls.
- [ ] Add embeddings and hybrid retrieval on the MariaDB vector layer.
- [ ] Reconsider Qdrant only if measurable functional or performance limits appear.

## Phase 3 — Capture integrations and general knowledge

- [ ] Telegram capture bot (evaluate grammY).
- [ ] Discord bot for explicitly authorized servers/channels (evaluate discord.js).
- [ ] WhatsApp share-to-capture and supported exports.
- [ ] Browser extension / share target (evaluate WXT).
- [ ] Additional platform adapters based on official API access and permitted acquisition methods.
- [ ] Cross-content concept and project relationships.

## Phase 4 — Specialized workspaces

- [ ] UI/UX design analysis and token extraction.
- [ ] Prototype screenshot-to-interface generation using screenshot-to-code; adopt only if quality, output safety and local/cloud provider requirements meet acceptance criteria.
- [ ] Live preview sandbox with restricted filesystem/network/process permissions.
- [ ] Design principles with source timestamps and evidence.
- [ ] Media title recognition and independent watchlists.
- [ ] Radarr/Sonarr API integrations with approval gates.
- [ ] Research workspace and comparison tools.
- [ ] Evaluate Haystack versus LlamaIndex only if the first-party retrieval layer becomes costly to maintain.

## Phase 5 — Trading Intelligence Lab

- [ ] Versioned strategy specification schema.
- [ ] Evidence-linked strategy extraction.
- [ ] Reusable context/setup/confirmation/entry/risk/exit module contracts.
- [ ] Visual strategy composer.
- [ ] Deterministic signal evaluation and backtest interface.
- [ ] Evaluate LEAN as an optional backtesting adapter against MT4-native validation requirements.
- [ ] MQL4/MQL5 export and generated-code validation.
- [ ] Performance comparison and strategy version history.

No extracted strategy may be represented as validated or enabled for live trading without explicit review and independent testing.

## Phase 6 — Agents and controlled automation

- [ ] Versioned skills and evaluation fixtures.
- [ ] Agent registry, tool permissions and scoped memory.
- [ ] Workflow orchestration and scheduled triggers.
- [ ] Review queue and approval policy engine.
- [ ] Execution audit trail and replayable runs.
- [ ] Optional model fine-tuning only after high-quality reviewed examples exist.

## Delivery rule

Complete vertical slices. Do not build every connector before the first end-to-end capture path works. Each phase should deliver tested behavior and documented limitations. Every feature starts with the reuse-first evaluation in docs/OPEN_SOURCE_ADOPTION.md.
