## Active task guard

- **Agent execution:** WAITING — EXTERNAL — the user-facing WhatsApp import slice is on the existing [PR #59](https://github.com/gurpreetsingh0098/personal-intelligence-ecosystem/pull/59), branch `feature/53-whatsapp-export-import`. The latest completed Actions run on the previous implementation head `cb7bad5107b7a971e7f909194a6fcab151d014bd` was [47770125665](https://github.com/gurpreetsingh0098/personal-intelligence-ecosystem/actions/runs/47770125665): Python/Ruff, Windows AssetStore and Docker Compose jobs passed; TypeScript lint failed on two Biome findings in the new import dialog. The source correction and checkpoint are now committed on the same branch; fresh exact-head CI is pending.
- **Scope:** finish the user-facing export-import workflow on PR #59: read-only preview, source date range, message/link/attachment/repeat counts, parser warnings and bounded message samples, explicit idempotent commit, and Inbox refresh. Preserve parser/API/DB/AssetStore work already on the branch. Do not implement Timeline or AI in this slice.
- **Branch / PR:** `feature/53-whatsapp-export-import` / [PR #59](https://github.com/gurpreetsing0098/personal-intelligence-ecosystem/pull/59), OPEN / DRAFT. The implementation commit immediately preceding the correction is `cb7bad5107b7a971e7f909194a6fcab151d014bd`; inspect the live PR head for the latest correction commit.
- **Previous exact-head CI:** run `47770125665` was tied to `cb7bad5107b7a971e7f909194a6fcab151d014bd`. Python/Ruff, Windows AssetStore and Docker Compose passed. TypeScript stopped at Biome lint because of an assignment expression in the idempotency-key fallback and event handlers on a static drop-zone element; formatting, typecheck, build and MariaDB integration steps in that job were skipped. These are source findings, not transient infrastructure errors.
- **Completed within #53:** bounded Android/iOS text/ZIP parser, metadata-only preview API, migration 011, import-batch/source-message/ordered-link/attachment persistence, AssetStore publication, idempotency conflict/retry handling, and the new drag/drop preview/explicit-import UI. The new dialog uses the existing Zod response contracts and no new dependency. The import flow remains draft pending exact-head checks and the outstanding #53 acceptance items.
- **In-flight operation:** source correction for the two Biome findings and a narrow mobile heading layout fix are committed on the same PR branch; inspect live branch and exact-head Actions before further writing.
- **Next action:** verify the new current-head CI. Then continue only with remaining #53 acceptance criteria such as separately supplied attachment files, retry/failure recovery cases and sanitized Android/iOS fixtures. Keep UI browser acceptance tied to #37; do not claim browser/device validation from source inspection.

## Repository snapshot

- **Snapshot date:** 2026-12-07.
- **Default branch:** `main`.
- **Observed main head:** `5182fbd43f23fb299b22ff2533c4a6a3d63f8aaf`.
- **Merged foundation:** PRs #49, #50, #51, #46, #58 and #56 are merged. #46 delivered recoverable removal; #58 made human review optional; #56 made the WhatsApp-first P0 roadmap canonical.
- **Canonical main roadmap:** Priority 0 — WhatsApp-first visual personal library. PR #56 merged its import-first workflow, ADR 0017 and implementation plan.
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
- **Plan PR:** [#56](https://github.com/gurpreetsingh0098/personal-intelligence-ecosystem/pull/56), OPEN / READY. Original exact-head CI passed in run 47722079893; the reconciled head needs fresh CI.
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
