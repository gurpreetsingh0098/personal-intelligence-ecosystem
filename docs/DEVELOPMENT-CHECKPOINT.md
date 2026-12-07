## Active task guard

- **Agent execution:** RUNNING — issue #53 next acceptance slice. The previous import/provenance slice is VERIFIED on exact head `8d3f46f98e1a48a3ca66d1d45df16dd1fb85cf3d`: run [47841769864](https://github.com/gurpreetsingh0098/personal-intelligence-ecosystem/actions/runs/47841769864) passed all four required jobs and 102/102 tests across five files, including 60 MariaDB capture/import integration tests. New parser/API commit regressions prove zero-byte and nonempty-but-unrecognized exports return `EXPORT_EMPTY` before creating batch/content/source/asset rows. Exact-head run [47842990169](https://github.com/gurpreetsingh0098/personal-intelligence-ecosystem/actions/runs/47842990169) confirmed the expected empty-export behavior but stopped at Biome formatting for one long call in `whatsapp-export-parser.test.ts`; Python/Ruff, Windows AssetStore and Docker Compose (including paired backup/restore) passed. The current commit applies Biome's exact multiline layout; fresh exact-head CI is required. Next after green: broaden sanitized parser variants and review remaining API rollback/asset-reconciliation edges.
- **Scope:** continue the existing WhatsApp export-import vertical slice for issue #53 on PR #59. Preserve parser/API/database/AssetStore work, read-only preview, bounded message samples, parser warnings, explicit idempotent commit and Inbox refresh. Hide container/message/link content while its only WhatsApp provenance is in a non-complete batch. Do not implement Timeline (#42) or AI (#54) in this slice.
- **Branch / PR:** `feature/53-whatsapp-export-import` / [PR #59](https://github.com/gurpreetsingh0098/personal-intelligence-ecosystem/pull/59), OPEN / DRAFT, targeting `main` at `5182fbd43f23fb299b22ff2533c4a6a3d63f8aaf`.
- **Latest implementation correction:** [`fc6e8da18ff8db3144f86499e3ef31de2cdb1122`](https://github.com/gurpreetsingh0098/personal-intelligence-ecosystem/commit/fc6e8da18ff8db3144f86499e3ef31de2cdb1122) applies the exact formatter layout reported by CI to `apps/web/src/WhatsAppImportDialog.tsx`. This is formatting-only; it does not change application behavior.
- **Failure evidence:** exact-head CI [run 47793015894](https://github.com/gurpreetsing0098/personal-intelligence-ecosystem/actions/runs/47793015894) failed on predecessor head `ffc6eb93b0a23f8535966fadfdd7cc797bc4e369`. The TypeScript job passed lint and failed only at step 8, Biome formatting in `apps/web/src/WhatsAppImportDialog.tsx`; typecheck/build/API integration steps were skipped after that failure. Windows AssetStore, Python/Ruff and Docker Compose jobs passed. The failed job log was inspected; this is a source-format failure, not an infrastructure failure.
- **Verification:** all four required exact-head CI jobs passed on `1ff74c8d3c9769d9f702c2375e6e30e96664f6fc` in [run 47817009753](https://github.com/gurpreetsingh0098/personal-intelligence-ecosystem/actions/runs/47817009753). The TypeScript job completed lint, Biome format, API/web typecheck, shared-contract typecheck, builds and MariaDB integration tests; Python/Ruff, Windows AssetStore tests and Docker Compose build/health/backup-restore smoke also passed.
- **Latest correction:** a shared SQL visibility guard now excludes WhatsApp container, message and link content while its only source path is a non-complete batch. It preserves visibility when the content also has an independent non-WhatsApp source or a completed WhatsApp association. Standard Inbox, full-text search and content detail use the same guard. A MariaDB integration test forces the second attachment stage to fail, verifies retryable content is hidden, then retries the same idempotency key and verifies the complete batch becomes visible without duplicating its first attachment.
- **Failure evidence:** exact-head CI [run 47817793201](https://github.com/gurpreetsingh0098/personal-intelligence-ecosystem/actions/runs/47817793201) completed on `306ddd7b731e8407d2f53256c26881b3a3412363`. Python/Ruff, Windows AssetStore and Docker Compose build, health, backup/restore and cleanup jobs passed. TypeScript lint passed but step 8 Biome format check failed only because `apps/api/tests/captures.integration.test.ts` line 529 is formatted as a multiline Kysely chain rather than the single line requested by Biome. Typecheck/build/MariaDB integration were skipped after the format gate. This is a source-format failure, not an infrastructure failure.
- **Latest formatting correction:** applied the exact Biome single-line layout in `apps/api/tests/captures.integration.test.ts`; the change is formatting-only and does not alter test behavior.
- **Verified parser correction:** `readHeader` ignores only leading U+200E/U+200F for header matching. `splitSender` removes directional controls from the display-only sender label, while leaving captured message body text unchanged (including a mark before an attachment tag). The Android plain-text fixture correctly expects one `MISSING_ATTACHMENT` warning because it contains a reference but no media bytes.
- **Verified ZIP security coverage:** synthetic in-memory archives cover absolute/malformed paths, case-insensitive collisions, unsupported compression, per-entry size, compression ratio, aggregate expansion and entry count. Exact-head run [47825555012](https://github.com/gurpreetsingh0098/personal-intelligence-ecosystem/actions/runs/47825555012) passed all four jobs; Vitest reported 92/92 API tests passing, including 18 parser tests. The follow-up adds a 16-segment path-depth cap and 15-second monotonic archive-processing budget, with explicit `ZIP_TIMEOUT` mapped to HTTP 408.
- **Latest verified implementation head:** `8d3f46f98e1a48a3ca66d1d45df16dd1fb85cf3d` ([CI run 47841769864](https://github.com/gurpreetsingh0098/personal-intelligence-ecosystem/actions/runs/47841769864)) passed all four required jobs: TypeScript lint/format/API and web typechecks/builds plus MariaDB integration; Python/Ruff; Windows AssetStore; and Docker Compose image/build/health/readiness and paired backup/restore smoke. Vitest reported **102/102 tests across five files**. The exact head verifies ZIP packaging round-trip and raw bytes, bounded archive rejection, overlapping exports, identical repeated messages, same archive replay with a new request key, source/ingestion timestamp separation, and per-content Trash/restore provenance with original asset-byte preservation. PR #59 remains draft while issue #53's remaining parser/commit edge cases and sanitized corpus work are completed.
- **Test-first evidence:** synthetic `android-export.txt` and `ios-export.txt` fixtures plus two parser regressions are committed. Exact-head run [47823709217](https://github.com/gurpreetsingh0098/personal-intelligence-ecosystem/actions/runs/47823709217) exposed the intended iOS U+200E header gap; the Android text-only export correctly produced one missing-media warning. Those assertions are now corrected and both pass on `c531f567189bfac2b3c9df9d48f100084175ffb1`.

## Repository snapshot

- **Snapshot date:** 2026-12-07.
- **Default branch:** `main`.
- **Observed main head:** `5182fbd43f23fb299b22ff2533c4a6a3d63f8aaf`.
- **Merged foundation:** PRs #49, #50, #51, #46, #58 and #56 are merged. #46 delivered recoverable removal; #58 made human review optional; #56 made the WhatsApp-first P0 roadmap canonical.
- **Canonical main roadmap:** Priority 0 — WhatsApp-first visual personal library. PR #56 merged the import-first workflow, ADR 0017 and implementation plan as `5182fbd43f23fb299b22ff2533c4a6a3d63f8aaf`.
- **Repository boundary:** this checkpoint belongs only to PIE, not Folio / Local Design Library.

## Reconciled delivery state

### #40 — Recoverable capture removal

- **PR:** [#46](https://github.com/gurpreetsingh0098/personal-intelligence-ecosystem/pull/46), merged 2026-12-07 as `bbe011c2d208806e62f324f58b98c386d370af3b`.
- **Reconciled implementation head:** `433302fcbfcdb23ecc915b643374767638106ee8`.
- **Verification:** all four required CI jobs passed on that exact head in [run 47747755200](https://github.com/gurpreetsingh0098/personal-intelligence-ecosystem/actions/runs/47747755200). Issue #40 is CLOSED.
- **Safety:** uses the existing `deleted_at` lifecycle; preserves source provenance, asset rows and physical bytes. No permanent deletion was introduced.

### #41 — Safe local image/video processing

- **PR:** [#47](https://github.com/gurpreetsingh0098/personal-intelligence-ecosystem/pull/47), branch `feature/41-safe-local-media`, OPEN / DRAFT.
- **Head:** `d9e6dc54ec36da38d4c3429fc38003ecd15a5c5d`, based on main before #40 and #58. It is now two main commits behind; GitHub reports a dirty/merge-conflict state because #40 and #41 both touch API/UI modules. Resolve semantically; do not overwrite either tree.
- **Exact-head CI:** the four required jobs passed in [run 47744614580](https://github.com/gurpreetsingh0098/personal-intelligence-ecosystem/actions/runs/47744614580).
- **Infrastructure POC:** three jobs passed in [run 47744614668](https://github.com/gurpreetsingh0098/personal-intelligence-ecosystem/actions/runs/47744614668).
- **Media evidence:** hosted Docker smoke processed a valid VP9/WebM fixture, checked metadata, JPEG poster, original SHA-256 preservation and HTTP 206 byte-range delivery. Full browser slideshow, responsive and accessibility acceptance still depends on #37.
- Do not start #42 until #41 acceptance is complete.

### #37 — Playwright browser smoke coverage

- **Issue:** [#37](https://github.com/gurpreetsingh0098/personal-intelligence-ecosystem/issues/37), OPEN / P2. Design and plan exist on branch `test/playwright-browser-smoke`; no implementation PR exists.
- **Prior local blocker:** this shell has Node 22.16.0, no Docker CLI/daemon, no repository checkout and no outbound network; local Node 24/Compose/browser evidence cannot be claimed.
- **Remote route:** GitHub-hosted Actions has already run Node 24 and Docker Compose successfully. Use a repository workflow to generate the npm lockfile and run an isolated E2E stack; never hand-edit lockfile data.
- **Purpose:** browser verification for #41 and later UI slices. It does not block #53 parser/domain/API work.

### #52 / #53 — WhatsApp-first capture-to-visual library

- **#52 epic and #53/#54/#55 tickets:** OPEN. #53 import is P0; #54 local constrained AI is P0 after #53/#39; #55 optional live intake is P1.
- **Plan PR:** [#56](https://github.com/gurpreetsingh0098/personal-intelligence-ecosystem/pull/56), MERGED as `5182fbd43f23fb299b22ff2533c4a6a3d63f8aaf` on 2026-12-07. Its WhatsApp-first specification, ADR 0017 and implementation plan are now on main.
- **#53 safe sequencing:** parser/API/import can begin before #41 browser acceptance. Preserve originals as inert attachments until safe media processing is accepted. Keep ZIP parsing bounded; preview read-only; maintain raw message text/time/order, attachments and ordered multi-link provenance. Use no WhatsApp session scraping or cloud archive parsing.
- **#42:** keep gated on #40 and #41; integrate the source-message contract from #53 after it is stable.

## Other open work

- [PR #39](https://github.com/gurpreetsingh0098/personal-intelligence-ecosystem/pull/39) — durable processing Activity workspace, OPEN / DRAFT; based on older main and overlapping job persistence contracts. Reconcile before resuming; do not duplicate.
- [PR #47](https://github.com/gurpreetsingh0098/personal-intelligence-ecosystem/pull/47) — safe local media; see its integration/browser gate above.
- [PR #57](https://github.com/gurpreetsingh0098/personal-intelligence-ecosystem/pull/57) — optional phone-to-PIE share capture, OPEN / DRAFT; last recorded implementation head `ae8117e9db7cafe636fb9014b0d8bc5fc711c129`. Android/iOS share-sheet validation remains outstanding; this is P1 and does not replace #53.
- Issue #36 is CLOSED / not planned under the owner workflow decision. Do not reopen it absent a changed owner request.

## Local / device checks not run

- No local Node 24 build/test, Docker Desktop run, Playwright/browser interaction, Windows-host bind-mount/named-volume crash drill, or Android/iOS share-sheet device validation was performed in this connected session.
- Hosted CI evidence is tied to exact stated heads. Every new branch commit requires fresh exact-head checks.

## Verification vocabulary

- **NOT STARTED** — no implementation has begun.
- **IN PROGRESS** — work is underway; state what is and is not complete.
- **IMPLEMENTED — UNVERIFIED** — changes exist, but required checks have not passed.
- **VERIFIED — NOT MERGED** — relevant checks passed on the exact stated PR head; integration is pending.
- **MERGED — VERIFIED** — merged and required latest-head checks confirmed.
- **BLOCKED** — progress cannot safely continue; state evidence and the unblock condition.
- **UNKNOWN — RECONCILE** — inspect GitHub before retrying or claiming completion.

Never claim tests, builds, Docker, browser, device or Windows-host checks unless actually executed and inspected.
