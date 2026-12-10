# Development roadmap

## Phase 0 — Repository and architecture foundation

- [x] Create initial repository scaffold.
- [x] Document product principles, system boundaries and the reuse-first engineering policy.
- [x] Complete the first open-source landscape audit and record adoption decisions.
- [x] Select MariaDB 11.8.10 LTS for relational storage and initial native vector search; defer Qdrant pending representative benchmarks.
- [x] Select Valkey 9.2.1 and BullMQ 6.7.10 + ioredis 6.1.0 for the prototype queue; verify AOF volume upgrade from 8.1.12, retries, deduplication, concurrency, worker restart and AOF recovery in CI.
- [x] Validate MariaDB vector indexing and Kysely 0.29.9 + mysql2 3.24.6 migrations, typed queries and native vector SQL in CI.
- [x] Add the main GitHub Actions workflow for Biome, TypeScript typechecks/builds, Ruff, Python tests and Compose validation.
- [x] Establish the initial Biome/Ruff formatting and lint baseline.
- [x] Generate and commit the npm v3 workspace lockfile (344 package entries) and switch Node CI to npm ci.
- [ ] Run the MariaDB vector, Kysely data-layer and Valkey AOF POCs locally on Windows/Docker Desktop.
- [ ] Validate application database pool lifecycle, readiness checks and durable queue-handler idempotency before production integration.
- [ ] Benchmark MariaDB with actual model embeddings, realistic filters and expected library sizes on the target PC.
- [ ] Benchmark faster-whisper, OCR and document extraction candidates on representative files and target GPU.
- [ ] Validate screenshot-to-code output quality and isolated preview security.
- [x] Add a portable Docker-first Compose deployment for the existing API, web app, processor and migration job; preserve durable named volumes and gate startup on health.
- [x] Verify Windows Docker Desktop TXT upload persistence across API-container restart and full container removal/recreation (manual user report, 2026-11-30).
- [ ] Complete a manual paired database/asset restore drill on Windows Docker Desktop and validate named-volume durability and restore on the target NAS, including host-reboot/crash cases.
- [x] Add local secret/configuration validation and setup verification — PR #71 merged; Node 24 tests and setup checks integrated into CI.

**Docker-first and paired backup/restore verification:** all four permanent CI jobs passed in [GitHub Actions run 46358524267](https://github.com/gurpreetsingh0098/personal-intelligence-ecosystem/actions/runs/46358524267) for commit `de11402e7dc1315dbfc635f5909665c32fca6911` on November 30, 2026. The Docker job built the API/web/processor images, started the full stack, passed migration/health/HTTP gates, and restored a disposable MariaDB + asset-volume backup. The test then verified metadata/checksum and compared the downloaded asset byte-for-byte. TypeScript/API integration, Python and Windows NTFS asset-store jobs also passed. Windows Docker Desktop TXT upload persistence across API restart and container recreation was manually reported successful on 2026-11-30. Manual Windows restore, target NAS and host-reboot/crash validation remain open.

**Current CI baseline:** all three permanent jobs passed in [GitHub Actions run 46316735875](https://github.com/gurpreetsingh0098/personal-intelligence-ecosystem/actions/runs/46316735875) for commit `9e332ef5f821ef0c0bc6ed8180235688534044cf` on November 29, 2026. TypeScript passed npm ci, Biome lint/format, API/web and shared-contract typechecks, API/web production builds, 9 MariaDB-backed API integration tests and 4 local asset-store unit tests. Python passed Ruff lint/format, processor tests and module compilation. Docker Compose validation passed.

## Phase 1 — Capture and library vertical slice

- [x] Implement URL/text capture API with canonical URL deduplication and idempotency keys.
- [x] Create initial MariaDB content/source schema and Kysely migration runner.
- [x] Implement inbox listing and content-detail API with source provenance.
- [x] Build the API-backed Inbox and content-detail UI with URL/text capture, client-side recent-item filters, contract validation, provenance display and explicit load/error/empty states.
- [x] Implement bounded local asset storage, content-addressed SHA-256 checksums, metadata persistence, safe attachment download and explicit integrity verification.
- [x] Add bounded, read-only asset reconciliation for unreferenced object candidates, missing referenced files and invalid storage keys.
- [x] Implement a cross-process per-object MariaDB lock and serialize upload publication with the metadata insert (ADR 0008).
- [x] Add a durable MariaDB orphan-candidate journal and lock-coordinated, read-only grace-period preview; keep destructive actions disabled.
- [ ] Implement the destructive reference-aware collector with an explicit opt-in, in-lock final reference check and bounded delete budget after race tests and target-volume validation.
- [ ] Validate Windows/Docker host-volume durability before enabling destructive asset cleanup. The containerized runtime and CI smoke test do not satisfy the manual filesystem/crash matrix in ADR 0008.
- [x] Integrate permitted public web-page extraction through a restricted processor adapter with connection-time SSRF checks, bounds and extraction provenance (ADR 0011).
- [x] Implement platform-scoped creator accounts, time-stamped profile snapshots and many-to-many content attribution contracts/schema (ADR 0012); keep capture sender separate from original author.
- [x] Preserve article-author attribution evidence from permitted acquisition adapters; leave plain-text author names unresolved when no stable account identity is available.
- [x] Capture article-author profile URL identity references and first profile snapshots from publisher-declared Schema.org JSON-LD when present; keep claims unresolved when no profile URL exists.
- [ ] Capture stable creator identity references and public profile observations from authorized platform APIs/exports.
- [x] Add creator search/filter and a creator detail view with profile history and attributed content; use initials until safe local avatar caching is supported.
- [x] Add user-defined creator labels with bounded colors, assign/remove controls and directory filtering.
- [x] Add saved creator collections/groupings with membership management and manual ordering (ADR 0014).
- [x] Add a local creator follow/watch list with active/paused/unfollowed states; retain creator identity and saved content on unfollow.

- [ ] Evaluate media acquisition only for user-owned or explicitly authorized exports where rights and provider terms permit; arbitrary third-party platform video downloading (including yt-dlp for YouTube/Instagram/Threads URLs) is out of scope.
- [ ] Integrate BullMQ/Valkey behind the first-party JobQueue interface after local Windows validation; keep handlers idempotent and durable job state in MariaDB.
- [ ] Implement a durable job lifecycle and processing progress UI.
- [x] Implement full-text search over saved titles, summaries, note text, canonical URLs and extracted webpage text.
- [ ] Add content-level tags and collections.
- [ ] Add a grounded chat flow over one content item.
- [ ] Add native MariaDB vector search after its POC; do not add Qdrant unless the benchmark requires it.

**Acceptance:** capture a URL, preserve its source and accessible assets locally, inspect processing stages, search it, and ask questions with citations to source evidence.

**Creator follow-only slice:** the local creator directory, profile detail/history, attributed-content list and local follow/pause/resume/unfollow controls are implemented in the follow-only API/UI slice. It performs no scheduled polling, automatic collection, media download or source-platform follow action. Automatic monitoring remains in Phase 3 and is gated on authorized connector capabilities and durable MariaDB-owned sync checkpoints/jobs.

**Creator labels slice:** user-defined labels, six bounded color tokens, creator assignment/removal, label management and label-based directory filtering are implemented on the existing MariaDB/Kysely, Express and React stack. Deleting a label removes its assignments only; it does not delete creator identities, attribution records or saved content. Saved creator collections/groupings remain separate roadmap work.

## Priority 0 — WhatsApp-first visual personal library (next implementation milestone)

**Status:** Approved for autonomous, ticket-driven implementation. This is the next product-delivery priority after the current foundation work; it precedes Phase 2 multimodal understanding and the broader Phase 3 connector expansion. Keep the existing Docker-first runtime, local-first data ownership, provenance and reuse-first policy.

**Parent specification:** [#38 — Visual media timeline, platform embeds and recoverable capture removal](https://github.com/gurpreetsingh0098/personal-intelligence-ecosystem/issues/38).

**Top product objective:** deliver the WhatsApp-to-PIE capture path: source messages with multiple links and optional instructions become durable message bundles, safely processed content items and an Instagram-inspired chronological library. User input is required only to provide an export or explicitly share content / configure an optional connector; routine capture and reversible local-library actions should run without per-item decisions.

**WhatsApp-first parent specification:** [#52 — WhatsApp-first capture-to-visual content library](https://github.com/gurpreetsingh0098/personal-intelligence-ecosystem/issues/52). The approved architecture and execution plan are [the product specification](superpowers/specs/2026-12-07-whatsapp-first-content-library.md), [the implementation plan](superpowers/plans/2026-12-07-whatsapp-first-content-library.md) and [ADR 0017 — WhatsApp export-first capture](decisions/0017-whatsapp-export-first-capture.md).

### WhatsApp-to-library delivery order

1. **WhatsApp export import — [#53](https://github.com/gurpreetsingh0098/personal-intelligence-ecosystem/issues/53) (P0).** Import user-exported chat text and optional included media. Persist source-message envelopes, source timestamp, sender display label, raw text, multiple ordered links, attachments and import provenance. Preview safely before commit; make re-import/retry idempotent.
2. **Visual Timeline — [#42](https://github.com/gurpreetsingh0098/personal-intelligence-ecosystem/issues/42) (P0).** Extend the existing Wall/List library, grouping multiple content cards under their originating message. Sort by original source-message timestamp (newest first), not the time PIE imported or processed it; retain ingestion time separately. Use stable ordering for equal or uncertain timestamps.
3. **Local AI interpretation — [#54](https://github.com/gurpreetsing0098/personal-intelligence-ecosystem/issues/54) (P0).** Interpret an optional message instruction as a schema-validated action plan scoped only to the message's links/attachments. Automatically run only reversible, allowlisted local-library actions and retain evidence/provenance. Reuse #39's durable job history.
4. **Official platform cards — [#43](https://github.com/gurpreetsing0098/personal-intelligence-ecosystem/issues/43) and [#44](https://github.com/gurpreetsing0098/personal-intelligence-ecosystem/issues/44) (P0).** Use official Meta public embeds and the official YouTube player. Other sources receive provider adapters only after separate review or a source-link fallback.
5. **Optional ongoing intake — [#55](https://github.com/gurpreetsing0098/personal-intelligence-ecosystem/issues/55) (P1).** Add a local share target first, then an explicitly configured 1:1 WhatsApp Business webhook or eligible official Groups API adapter. This is never a prerequisite for archive import or the visual library.

### Locked WhatsApp and AI defaults

- The baseline is WhatsApp's user-initiated **Export chat** flow, with or without media. A WhatsApp export is not a restorable chat backup and may not contain all historical media. No linked WhatsApp account is needed for the first release.
- Do not use Baileys, whatsapp-web.js, browser session automation, QR login scraping, local WhatsApp database parsing or private endpoints. The official Groups API is a conditional business capability, not a general reader for existing personal groups.
- Reuse MariaDB/Kysely, content_items/source_records, the current content-addressed AssetStore and #39's processing-job/event model. Keep binary files out of database rows and queue payloads.
- Use a streaming ZIP reader behind a bounded parser adapter. Current candidate: yauzl 3.4.0 plus @types/yauzl 3.4.0 (MIT); pin only after the implementation-time dependency/security review. Reject traversal, symlinks, conflicting paths, archive bombs and unbounded expanded data.
- Use the existing local Ollama runtime with JSON-Schema structured outputs and Zod validation. Do not add a generic agent framework for a finite set of local actions; do not send private chat content to a cloud model by default.
- Treat messages, webpages, captions, transcripts, OCR and model results as untrusted data. AI may not create tools, widen scope, call arbitrary URLs or run external actions.
- Capture and preserve source data before AI runs. If Ollama is unavailable or the instruction is ambiguous, capture still succeeds and AI work remains deferred or needs_review.
- Reuse ADR 0011's SSRF-restricted public text extraction, #41 safe local-media processing, #43 Meta embeds and #44 YouTube player. Do not download arbitrary third-party audiovisual content.
- Activate BullMQ/Valkey background workers only after ADR 0004's local Windows/Docker validation gate is actually complete.

**Existing issue alignment:** #53 creates the source-message data seam; #42 owns the visual browsing surface; #54 owns constrained AI interpretation; #43/#44 own official provider previews; #55 is optional. #40 is complete; continue #39, #41 and #37 in their current scope. Do not recreate their code or make an unrelated roadmap task block their existing acceptance work.


### Delivery sequence

1. **Recoverable capture lifecycle — [#40](https://github.com/gurpreetsingh0098/personal-intelligence-ecosystem/issues/40) (P0).** Implement soft removal, Undo, Trash and Restore using the existing `deleted_at` lifecycle. Preserve source provenance, asset metadata and physical bytes. Permanent deletion remains out of scope.
2. **Safe local media — [#41](https://github.com/gurpreetsingh0098/personal-intelligence-ecosystem/issues/41) (P0, parallel with #40).** Validate actual image/video signatures and resource bounds; preserve originals; generate safe image thumbnails/video posters; implement bounded video Range delivery and ordered, accessible image slideshow.
3. **Visual Timeline — [#42](https://github.com/gurpreetsingh0098/personal-intelligence-ecosystem/issues/42) (P0, after #41).** Add a media-aware paginated API and responsive date-grouped masonry Wall with a List alternative, search, filters, detail/lightbox, provenance and accessible states. Integrate source-message bundles from #53; order them by original source-message timestamp, keep import time separate, and preserve message-to-card ordering.
4. **Instagram + Threads — [#43](https://github.com/gurpreetsingh0098/personal-intelligence-ecosystem/issues/43) (P0, after #42).** Add Threads classification and official Meta public embeds behind strict isolation, allowlists, lazy activation, rate limits and robust fallback.
5. **YouTube — [#44](https://github.com/gurpreetsingh0098/personal-intelligence-ecosystem/issues/44) (P0, after #42; parallel with #43).** Add recognized video cards and the official YouTube player, activated by the user, retaining provider controls and policy-compliant metadata behavior.

### Dependency and verification rules

```text
#40 Trash / Undo / Restore       #41 Safe local media
                                      |
                                      v
                                #42 Visual Timeline
                                  /          \\
                                 v            v
                         #43 Instagram/    #44 YouTube
                             Threads
```

- [#37 — Playwright browser smoke coverage](https://github.com/gurpreetsingh0098/personal-intelligence-ecosystem/issues/37) is the browser-verification enabler. Start API, domain and UI implementation without waiting for #37; add full browser acceptance coverage as soon as its isolated Docker test infrastructure is merged.
- Implement one coherent vertical slice per issue. Use tests-first at public behavior seams, recorded provider fixtures (never live provider dependencies in CI), and security checks for untrusted embeds/media. The implementation agent performs a full diff/spec/security self-review; a separate human review is optional feedback, not a merge prerequisite.
- Reuse existing MariaDB/Kysely, Express/Zod, content-addressed asset storage and Docker services. Add schema only where justified; avoid parallel asset stores and N+1 timeline queries.
- Keep third-party hosted media as official embeds/players. Do not scrape private content, bypass provider controls, or download/cache arbitrary Instagram/Threads/YouTube audiovisual files. User-owned or explicitly authorized media may be processed locally within documented rights and bounds.
- Do not enable permanent asset deletion or destructive garbage collection as part of this milestone; ADR 0008 durability and reference-aware locking gates remain mandatory.
- Completion requires API integration, media fixture, embed security, responsive/accessibility and Playwright evidence tied to the exact final commit SHA. Record unavailable provider/browser checks honestly.

**Autonomous execution rule:** Once implementation begins, proceed in dependency order without asking for routine approval between tickets. Human reviews are not a default gate; the agent owns implementation review, security checks, tests and CI evidence. The owner may provide input at any time, and that feedback must be incorporated when given. Pause only for a material product decision that cannot be safely inferred, a destructive/data-loss or irreversible action, missing required credentials/rights, an external permission boundary, or a verification blocker that cannot be safely bypassed. Every PR must link its issue, include tests and a concise evidence summary, and use GitHub auto-merge after agent review and exact-head checks have started successfully.

## Phase 2 — Multimodal understanding

- [ ] Add faster-whisper transcription and timestamped segments after accuracy/performance evaluation.
- [ ] Add image OCR and vision analysis; compare PaddleOCR and Tesseract.
- [ ] Add video frame sampling and frame-to-transcript alignment.
- [ ] Evaluate Docling against lighter document parsers for PDFs, DOCX, PPTX and tables.
- [ ] Add classification and structured extraction schemas.
- [ ] Add versioned creator-profile and authored-content topic/interest interpretations with evidence references, uncertainty and user review; keep self-description separate from inferred expertise.

- [ ] Add provenance, review and reprocessing controls.
- [ ] Add embeddings and hybrid retrieval on the MariaDB vector layer.
- [ ] Reconsider Qdrant only if measurable functional or performance limits appear.

## Phase 3 — Capture integrations and general knowledge

- [ ] Telegram capture bot (evaluate grammY).
- [ ] Discord bot for explicitly authorized servers/channels (evaluate discord.js).
- [ ] WhatsApp group-export importer and source-message bundles — [#53](https://github.com/gurpreetsingh0098/personal-intelligence-ecosystem/issues/53) (promoted to P0 under #52).
- [ ] Optional local share target / supported WhatsApp Business intake — [#55](https://github.com/gurpreetsing0098/personal-intelligence-ecosystem/issues/55) (P1; not required for the archive workflow).
- [ ] Browser extension / share target (evaluate WXT).
- [ ] Additional platform adapters based on official API access and permitted acquisition methods.
- [ ] Extend each authorized connector to emit stable platform creator IDs, profile snapshots and role-aware attributions through the shared creator contract.
- [ ] Add connector-declared creator-monitoring capabilities using authorized webhooks/push events, official incremental APIs, ActivityPub outboxes or RSS/Atom feeds where available; otherwise keep follow-only/manual refresh behavior.
- [ ] Add opt-in automatic collection of new creator posts through the canonical capture pipeline, with idempotent platform-ID/URL deduplication and source/creator provenance.
- [ ] Add creator sync checkpoints, rate-aware scheduling, bounded retries/backoff, last/next-check status, manual sync, content filters and explicit bounded historical backfill.
- [ ] Add user-reviewed cross-platform creator identity linking after attribution provenance and durable job processing are in place.

- [ ] Cross-content concept and project relationships.

## Phase 4 — Specialized workspaces

- [ ] UI/UX design analysis and token extraction.
- [ ] Prototype screenshot-to-interface generation using screenshot-to-code; adopt only if quality, output safety and local/cloud provider requirements meet acceptance criteria.
- [ ] Live preview sandbox with restricted filesystem/network/process permissions.
- [ ] Design principles with source timestamps and evidence.
- [ ] Media title recognition and independent watchlists.
- [ ] Radarr/Sonarr API integrations with approval gates.
- [ ] Research workspace and comparison tools.
- [ ] Use creator attribution and topic history in research comparisons and source-grounded creator summaries.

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

## Creator identity milestone

Creator identity is a shared library capability, not a social-network-specific workspace. Build the identity/snapshot/attribution schema before expanding platform connectors, then incrementally enrich it through authorized adapters. Do not block core capture on profile enrichment: a content item remains valid when its creator is unknown, unavailable or unresolved. Local following and authorized automatic new-content collection are specified separately in [ADR 0013](decisions/0013-creator-following-and-monitoring.md).

## Delivery rule

Complete vertical slices. Do not build every connector before the first end-to-end capture path works. Each phase should deliver tested behavior and documented limitations. Every feature starts with the reuse-first evaluation in docs/OPEN_SOURCE_ADOPTION.md.
