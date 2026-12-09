# WhatsApp-first Content Library Implementation Plan

> **For agentic workers:** implement one GitHub issue at a time in dependency order. Every issue uses tests-first vertical slices; preserve the repository's branch, quality and checkpoint protocol. Human review is optional owner feedback, not a merge gate; the implementation agent owns the full review and verification. Do not start overlapping implementations on the same scope.

**Goal:** Convert supported WhatsApp group exports into durable, context-preserving content bundles, enrich them with safe local AI actions, and browse them in PIE's chronological visual library.

**Architecture:** Extend the existing modular monolith, canonical content/source model, content-addressed AssetStore, MariaDB/Kysely persistence and durable processing lifecycle. Keep the WhatsApp parser and AI provider behind first-party interfaces; use official provider embeds and the existing safe extraction/media services.

**Tech Stack:** Node.js 24+, TypeScript, Express, Zod, Kysely, MariaDB, React 19, Tailwind CSS 4, existing Python media processor, local Ollama; candidate ZIP reader yauzl 3.4.0 + @types/yauzl 3.4.0 (MIT), subject to a pinned dependency/security review.

**Spec:** docs/superpowers/specs/2026-12-07-whatsapp-first-content-library.md

## Global constraints

- Local-first storage; MariaDB remains the system of record.
- PR #51 is already merged; follow the current continuity protocol and update the checkpoint as each coherent slice advances.
- Reuse #39, #40, #41 and #42; do not duplicate their in-flight implementation.
- Do not enable BullMQ/Valkey worker execution before ADR 0004's local Windows/Docker validation.
- Archive preview is read-only; archive import is atomic/idempotent and strictly bounded.
- Preserve source_message_at separately from ingested_at; timeline order uses source_message_at.
- All source text/media/model output is untrusted; use Zod at external/process boundaries.
- No personal-group scraping, reverse-engineered WhatsApp clients, private endpoints or login-cookie reuse.
- No default cloud inference; no third-party audiovisual copying without required rights and provider permission.
- No prompt-defined tools, arbitrary shell/filesystem access or external side effects.
- Every PR requires a full agent-side diff/spec/security review and exact-head CI evidence. Human review is optional owner feedback, not a default gate.

## Review focus

- Timezone ambiguity, DST changes, locale-specific date formats and system messages must not silently reorder messages; fixtures assert preserved raw timestamps and explicit confidence/fallback.
- Repeated identical messages by one sender must not be collapsed by over-aggressive fingerprint deduplication; tests cover same-second collisions and overlapping exports.
- ZIP central-directory names, traversal paths, symlinks, duplicate entries, decompression bombs and inconsistent size metadata must be rejected within strict resource budgets.
- Exported media may be missing, renamed, duplicated or ambiguously associated; preview must disclose ambiguity rather than attach a file to the wrong message.
- Prompt injection inside the message, linked page, captions, OCR and model response must never expand the action allowlist or change target IDs.

---

## Delivery map

| Order | Issue | Deliverable | Dependency |
|---|---|---|---|
| 0 | #39, #40, #41 | Durable jobs, recovery and safe local media foundations | #40 is merged; #39 and #41 remain in their existing PRs. Finish acceptance without duplicating |
| 1 | #53 | WhatsApp export preview/import with source-message bundles and multi-link provenance | Existing content/asset APIs; safe inline preview may wait for #41 |
| 2 | #42 | Wall/List timeline grouped by message time and source-message bundles | #40 + #41 accepted; #53 message model agreed |
| 3 | #54 | Safe local AI interpretation and allowlisted action execution | #53 + #39 |
| 4 | #43 + #44 | Official Meta embeds and YouTube player cards | #42 stable renderer |
| 5 | #55 | Optional local share target and supported WhatsApp Business intake | #53; optional and never blocks the core workflow |

## Task 0: Reconcile in-flight foundations

**Files:** none unless the existing issue requires changes on its own branch.

- [x] Reconcile #40 through PR #46 with current main and verify all four required exact-head CI jobs; it merged as `bbe011c2d208806e62f324f58b98c386d370af3b`.
- [ ] Reconcile live PR #39 and PR #47 against current main; preserve their existing implementation and exact-head CI evidence.
- [ ] Verify the current acceptance gate for #39's MariaDB job lifecycle and ADR 0004's local Windows/Docker validation.
- [ ] Keep #41 in its existing PR; do not duplicate safe-media implementation or claim browser/host-volume acceptance without evidence.
- [ ] Keep #37 as the browser E2E enabler; do not block parser/API implementation on browser tooling.

## Task 1: Build a deterministic WhatsApp archive parser (#53)

**Candidate files/modules:**
- Create a first-party parser module under apps/api/src/services or a domain-specific capture module.
- Create sanitized fixtures under the existing API test/fixture conventions.
- Add shared parse-result contracts under packages/contracts/src.
- Add yauzl and typings to the relevant workspace only after its locked version, transitive tree, licence and security review are recorded.

**Interface:** parser input is a staged export file plus explicit attachment inputs and bounded parse options; output is a read-only preview containing conversation label, ordered source-message candidates, source timestamp/raw timestamp, display-only sender label, raw text, URL list, attachment references, warnings and fingerprint. No database writes or network requests occur during parsing.

- [x] Write fixture-driven failing tests for Android/iOS export headers and message forms, Unicode/emoji, multiline content, locale/time variants, system messages, deleted/edited placeholders, zero/multiple links and attachment names.
- [x] Write security tests for absolute paths, traversal, symlinks, duplicate conflicting names, unsupported compression, malformed names, oversized entries, aggregate expansion, compression ratio and archive timeout.
- [x] Verify the parser tests fail for missing parser behavior; the first tests-first exact-head run exposed the iOS U+200E header-detection gap before the parser correction.
- [x] Implement streaming ZIP entry iteration with strict byte, entry, expansion, ratio, path-depth and monotonic-time limits; accept only the supported text/media forms.
- [x] Implement deterministic text parsing that retains message body lines, message order and raw timestamp text while excluding only the final file-line terminator from the last message body; retain the complete original export text in the batch.
- [x] Extract URLs in original appearance order; preserve exact submitted URL and separately derive normalized identity.
- [x] Return explicit warnings for timezone ambiguity, missing media and uncertain attachment-to-message association; reject unsupported/empty formats with stable parser error codes.
- [x] Run the parser unit/fixture suite and Biome checks; exact-head CI [47843499301](https://github.com/gurpreetsingh0098/personal-intelligence-ecosystem/actions/runs/47843499301) passed all 104 tests and all four required CI jobs.
- [x] Review the diff for unbounded buffering, path construction from user filenames, network use and silent timestamp assumptions; parsing is bounded, ZIP entries are never extracted to disk, URLs are never fetched, and ambiguous timestamps remain uncertain.

## Task 2: Persist import batches and source-message bundles (#53)

**Files/modules:**
- Add Kysely migration(s) and DatabaseSchema table definitions.
- Extend shared Zod contracts for import preview/commit, batches, source messages and ordered message-content links.
- Add a domain service and API routes; keep route handlers thin.
- Extend Inbox capture/import UI with an explicit preview and import confirmation.

**Interface:** preview is read-only. Commit accepts a validated preview/batch token and idempotency key, persists the batch plus all source-message envelopes and message-item relations atomically, and publishes no AI work until the source data is committed.

- [x] Write MariaDB integration tests for preview non-mutation, import commit, empty/zero-message exports, multiple URLs, attachment linking and retryable partial-attachment failure/rollback visibility.
- [x] Support one user-exported `.txt` plus separately supplied media files. Package selected files locally into a bounded standard ZIP and reuse the same preview/commit endpoints; preserve attachment filename association.
- [x] Verify the browser-generated ZIP round-trips through the server parser, preserving the attachment filename association and exact media bytes.
- [x] Write idempotency tests for same archive reimport with both the same key and a new request key, partial attachment retry, identical same-author messages and overlapping exports; network transport retry is represented by the same-key replay contract.
- [x] Write tests asserting original source timestamp and ingestion timestamp remain separate.
- [x] Write tests asserting source records, source-message envelopes and asset metadata survive #40-style per-content soft deletion/restore, including exact original asset-byte preservation.
- [x] Implement the minimum schema: import batch, source-message envelope and ordered message-to-content relation; add indexes for chronological retrieval and external/idempotency identity (migration `011_whatsapp_imports.ts`).
- [x] Reuse the existing AssetStore for originals; publish attachment bytes only after archive validation and successful staged writes.
- [x] Ensure a failed commit cannot leave partially visible source-message bundles: a MariaDB integration test forces a later attachment-stage failure, verifies retryable batch content is hidden from Inbox/detail/search, then retries idempotently and verifies visibility returns without duplicating an already-stored attachment.
- [x] Build a compact import preview with message/link/media counts, date range, duplicate count and warnings.
- [x] Run API integration tests, shared contract typecheck, API/web builds, Biome and Docker smoke; latest exact-head CI [#47850399056](https://github.com/gurpreetsing0098/personal-intelligence-ecosystem/actions/runs/47850399056) passed all four required jobs and **106/106 tests across five files** (63 capture/import integration tests).
- [x] Review generated SQL, indexes, locks, transaction scope and data migration rollback, including migration `012_whatsapp_conversation_identity.ts`; MariaDB integration regressions now cover identity separation, downgrade safety and down/up preservation. Exact-head CI [#47850399056](https://github.com/gurpreetsingh0098/personal-intelligence-ecosystem/actions/runs/47850399056) passed.
- **SQL/transaction review result:** the unique `source_identity_sha256` index is the race-safe conversation-scoped deduplication constraint; raw `source_sha256` remains separately indexed for byte-integrity lookups. Batch creation, message/link envelopes, source records and idempotency mappings commit in one MariaDB transaction. Asset writes remain a separate filesystem/DB boundary: the content-addressed AssetStore and MariaDB advisory lifecycle lock make writes repeatable; failed attachment stages mark the batch `retryable` and keep its content hidden until completion rather than implying a cross-system transaction. The migrator retains `disableTransactions: true` because MariaDB DDL implicitly commits; migration `012` uses replay-safe add/backfill/update/index steps. Its downgrade checks for repeated raw checksums **before any mutation**, refuses a lossy rollback, and the MariaDB down/up test exercises container, message and URL-link source records. Verified on exact-head CI [#47850399056](https://github.com/gurpreetsing0098/personal-intelligence-ecosystem/actions/runs/47850399056).

## Task 3: Extend the visual Timeline (#42)

**Files/modules:**
- Extend the media-aware timeline query/DTO and its integration tests.
- Extend existing Timeline/Inbox components; reuse the current lightbox/detail patterns rather than introducing a second gallery.
- Add source-message grouping and chronological sort to the Timeline presentation model.

- [ ] Write API tests for chronological order by source_message_at, stable tie-breaks, null/ambiguous timestamps, mixed connector content and pagination cursor stability.
- [ ] Write API tests proving trashed items do not appear and source-message context survives restore.
- [ ] Implement bounded joins/prefetch for message, content, source and assets; assert no per-card N+1 queries.
- [ ] Add message bundles that keep context, sender, timestamp and child links/attachments grouped.
- [ ] Make Wall the default and preserve List as an alternative; both views operate on the same result set.
- [ ] Add platform/media/date/tag/collection/processing filters, search, pagination and large-library virtualization where the current data contract warrants it.
- [ ] Use official provider preview descriptors for #43/#44 and intentional fallback cards when unavailable.
- [ ] Run API/UI unit tests and browser tests once #37 is merged; inspect desktop, tablet and mobile layouts in one bounded visual pass.
- [ ] Verify keyboard/focus/touch/reduced-motion, no sound autoplay, empty/error/loading/unsupported states and original-source navigation.

## Task 4: Interpret source-message instructions locally (#54)

**Files/modules:**
- Add a shared versioned action-plan Zod schema in packages/contracts.
- Add an Ollama adapter behind a first-party model-provider interface.
- Add an action registry/policy evaluator in the API/domain layer.
- Persist plans/derived output with MariaDB and #39 processing jobs/events.

- [ ] Write schema tests for valid plans, unknown actions, invalid arguments, duplicate targets, out-of-bundle IDs and overscoped instructions.
- [ ] Write deterministic adapter tests for valid structured output, malformed JSON, timeout, unavailable model and provider error.
- [ ] Write red tests for prompt injection in source text, page extraction, captions and model output.
- [ ] Implement JSON-Schema structured output with a low-variance prompt and strict Zod validation.
- [ ] Bind plans to a specific source message and its exact ordered child item IDs; the model cannot add targets.
- [ ] Implement only reversible local actions: restricted text extraction, summarization, key points, concepts/comparisons, bounded tags, existing collection membership and source-linked notes.
- [ ] Add a deterministic policy check immediately before every action. Unknown or ambiguous intent becomes needs_review.
- [ ] Store every derivation separately with provider/model/prompt/schema/policy/action-registry version, timestamps, source IDs and evidence references.
- [ ] Make each action idempotent and retryable; a model failure must not affect imported source records.
- [ ] Run model contract tests with a fake provider; CI does not download a model or call the cloud.
- [ ] Benchmark local candidate models on representative message and link instructions on the target machine before setting a default model. Record latency, VRAM/RAM, JSON validity and action-selection accuracy.

## Task 5: Integrate official provider previews (#43, #44)

**Files/modules:** reuse the provider descriptor, embed isolation and timeline renderer specified by #38/#43/#44.

- [ ] Recheck current Meta/Google policies and API behavior immediately before implementation.
- [ ] Validate Instagram/Threads URL hosts and IDs; call official Meta oEmbed only for eligible public posts.
- [ ] Isolate Meta embed HTML from the main React application; enforce CSP/host allowlists, lazy activation, timeouts, rate limits and fallback cards.
- [ ] Validate YouTube IDs and construct player URLs only from the official embed origin.
- [ ] Load YouTube players only after explicit user action; preserve branding and player controls.
- [ ] Use sanitized provider fixtures for unavailable, removed, private, region-blocked, rate-limited and malformed cases.
- [ ] Do not store third-party audiovisual copies; respect provider metadata expiry/refresh/deletion terms.

## Task 6: Add optional live capture (#55)

**Files/modules:** PWA share target and optional isolated webhook adapter; reuse #53 source-message contract and the existing capture API.

- [ ] Implement local PWA/share-target intake first; keep it entirely on the local PIE deployment.
- [ ] Add synthetic tests for shared URL/text/files, repeated share, network interruption and upload retries.
- [ ] Only add WhatsApp Business webhooks where official account eligibility, credentials and group/1:1 semantics are confirmed.
- [ ] Verify webhook signatures/challenge, idempotency, replay rejection, bounded request sizes and secret redaction.
- [ ] Clearly label a one-to-one forward-to-business-number path; never describe it as reading personal groups.
- [ ] Add connector pause/disable and health/last-received/last-error status.
- [ ] Keep this ticket P1 and independent of archive import and timeline delivery.

## Verification and rollout

- Run narrow parser/domain tests before integration tests.
- Run MariaDB-backed API tests, shared contract typechecks, Biome, production builds, Python processor checks and Docker Compose smoke as impacted.
- Use sanitized WhatsApp exports, media fixtures and provider fixtures; never use personal chat exports or live platform accounts in CI.
- Add Playwright acceptance for import preview/commit, message bundles, visual wall/list, filtering, detail/lightbox, processing/recovery and responsive overflow after #37 exists.
- Capture evidence against the exact PR head SHA. State explicitly which host/device/manual checks were not run.
- Use GitHub auto-merge after agent review and exact-head required checks have started without failures. Never bypass configured protections; human approval is not a default gate.

## Rollback and data safety

- Keep originals immutable and content-addressed.
- A schema rollback must not destroy imported source data without an explicit migration/backup plan.
- Failed derived processing may be retried or discarded; it must never remove source-message envelopes, child content, original attachments or user-authored notes.
- No permanent deletion or destructive asset collection is introduced by this roadmap.
