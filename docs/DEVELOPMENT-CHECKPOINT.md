# Development Checkpoint — Personal Intelligence Ecosystem

> Recovery pointer only. Reconcile this snapshot with live GitHub before resuming; the canonical roadmap and issue acceptance criteria remain authoritative.

## Repository snapshot

- **Snapshot date:** 2026-12-03
- **Default branch:** `main`
- **Observed main head:** `6cabdbb0c92a84ba5f93a277742231f5b6391061` — roadmap prioritization commit.
- **Continuity protocol:** [PR #49](https://github.com/gurpreetsingh0098/personal-intelligence-ecosystem/pull/49), OPEN / DRAFT, branch `chore/persistent-development-continuity`. Latest verified head `ceb065cd5041e2b433e673d6adb288d7d72da27a` passed all four CI jobs in exact-head run `47065597856`. This checkpoint refresh creates a new head and requires a new exact-head CI run.
- **Current product priority:** Priority 0 — Visual-first Personal Library, sequenced by `docs/ROADMAP.md`: #40 recoverable removal, #41 safe local media, #42 Visual Timeline, then #43/#44 official platform embeds/players.
- **Do not mix repositories:** all work in this checkpoint belongs exclusively to Personal Intelligence Ecosystem. Folio / Local Design Library is a separate project.

## Reconciled delivery state

### #40 — Recoverable capture removal

- **PR:** [#46](https://github.com/gurpreetsingh0098/personal-intelligence-ecosystem/pull/46), `feature/40-recoverable-trash-undo`.
- **Head:** `7ad099d59ea8a7c590a7c12e61037fcea443dc95`.
- **Status:** IMPLEMENTED; required CI VERIFIED (run `46958216231`, all four jobs successful); PR is OPEN and non-draft.
- **Remaining:** independent human review before merge. Do not recreate this feature.

### #41 — Safe local image/video processing

- **PR:** [#47](https://github.com/gurpreetsingh0098/personal-intelligence-ecosystem/pull/47), branch `feature/41-safe-local-media`, OPEN / DRAFT.
- **Latest head:** `8c11afdeabe01b0a20b166c94035cc798527996c` (50 commits ahead of main, 0 behind at last compare).
- **Earlier exact-head CI:** [run 47065531374](https://github.com/gurpreetsingh0098/personal-intelligence-ecosystem/actions/runs/47065531374) confirmed the worker was attached only to `personal-intelligence_processor_internal`, had no published ports and used a read-only asset mount, but failed during the real processing request. The media container logged Uvicorn HTTP 503 `Exceeded concurrency limit` for `POST /media/process`; backup/restore was skipped. TypeScript, Python and Windows jobs passed. Infrastructure POC [run 47065531299](https://github.com/gurpreetsingh0098/personal-intelligence-ecosystem/actions/runs/47065531299) passed all three jobs.
- **Root cause / fix:** Uvicorn `--limit-concurrency 1` rejects the first request because its connection count reaches the configured limit. Dockerfile now sets the bounded limit to `2`, allowing one active request while still rejecting a second concurrent connection. The smoke diagnostic's literal backslash-n was also corrected; no isolation assertion was weakened.
- **Current exact-head verification:** CI [run 47066809610](https://github.com/gurpreetsingh0098/personal-intelligence-ecosystem/actions/runs/47066809610) is IN_PROGRESS on `8c11afdeabe01b0a20b166c94035cc798527996c`. TypeScript/API, Python media tests and Windows asset-store jobs passed; Docker image build is still running, so the derivative API smoke and paired backup/restore have not run yet. Infrastructure POC [run 47066809601](https://github.com/gurpreetsingh0098/personal-intelligence-ecosystem/actions/runs/47066809601) passed all three jobs. Do not mark #41 verified until the Docker smoke and backup/restore pass.
- **Code/test reconciliation:** API media metadata/derivative registration, safe inline preview delivery, bounded single-range video streaming, persisted image ordering and slideshow/player component are implemented. Worker validates storage-key shape, regular-file identity, exact byte size and content-addressed SHA-256 before parsing; uses bounded Pillow processing and pinned FFmpeg 9.1 with file-only protocol, allowlisted formats/codecs and bounded probe/poster generation. Compose mounts assets read-only, runs worker non-root with no capabilities and resource limits, and attaches it only to `processor_internal`, which is configured internal. Fixture/API tests cover malformed signatures, corruption/resource limits, tampered stored objects, original-byte preservation, derivative headers, order persistence, retry/failure behavior and video ranges.
- **Local verification:** the standard-library PNG fixture generator was checked for its 79-byte PNG signature/chunk structure. No local Docker Compose, browser, Windows-host or device run was performed; exact-head CI is the current feedback loop.
- **Remaining risks/gaps:** browser keyboard/touch/reduced-motion interaction verification remains pending; #37 enables browser E2E but does not block API/UI implementation. A database failure after derivative object publication can leave an unassociated object under ADR 0008's conservative reconciliation model; explicit DB-failure injection remains untested. Do not add unsafe cleanup or physical asset deletion.

### Other in-flight work

- [PR #39](https://github.com/gurpreetsingh0098/personal-intelligence-ecosystem/pull/39) — durable processing activity workspace, OPEN / DRAFT. Lower priority than P0 #41; avoid scope overlap.
- [PR #35](https://github.com/gurpreetsingh0098/personal-intelligence-ecosystem/pull/35) — autonomous development lifecycle documentation, OPEN / DRAFT. Reconcile against #49 before changing overlapping guidance.
- [PR #49](https://github.com/gurpreetsingh0098/personal-intelligence-ecosystem/pull/49) — continuity protocol docs, OPEN / DRAFT; previous head `ceb065cd5041e2b433e673d6adb288d7d72da27a` passed all four jobs in exact-head CI run `47065597856`. This checkpoint refresh will trigger a new run.
- Re-query all open PRs, branches, linked issues and checks on resume; this list is not a durable substitute for live state.

## Current task and next action

**Current task:** Finish #41 verification on its existing branch after fixing the worker's Uvicorn concurrency ceiling exposed by the real Docker smoke.

1. Inspect exact-head CI run `47066809610` and infrastructure POC run `47066809601` for `8c11afdeabe01b0a20b166c94035cc798527996c`; ensure the real derivative API path, network/read-only isolation checks and paired backup/restore pass.
2. Reconcile #41's complete acceptance checklist against the latest branch code and tests. Current code covers signature/resource checks, immutable originals, safe derivatives, ordered slideshow, bounded video ranges and partial derivative-upload failure. Browser interaction E2E is gated on #37; DB-failure injection after derivative publication remains an explicit test gap, with safe orphan handling governed by ADR 0008.
3. Continue implementation in PR #47 only while it remains one coherent #41 milestone. Keep the worker isolated, original bytes immutable, media inputs bounded, and all cleanup reference-aware.
4. Once #41 is complete, review its full diff and exact-head CI, then seek independent review. Only after #41 is accepted should #42 Visual Timeline begin.
5. Keep #40 moving through independent review; do not merge or bypass review requirements autonomously.

## Verification vocabulary

- **IMPLEMENTED:** code or documentation exists.
- **VERIFIED:** relevant tests/checks were actually run and their results inspected on the exact stated commit.
- **MERGED:** GitHub reports the PR merged.
- **ACCEPTED:** issue acceptance criteria and required review/verification are satisfied.
- **PENDING / BLOCKED / UNKNOWN:** use when evidence is missing, a required dependency is unavailable, or status cannot be confirmed.

Never describe a commit as CI-passing without exact-head evidence. Never claim local Docker, browser, Windows host or device checks unless actually executed.
