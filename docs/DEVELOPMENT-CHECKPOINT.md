# Development Checkpoint — Personal Intelligence Ecosystem

> Recovery pointer. Reconcile this snapshot against live GitHub before resuming; canonical issue acceptance, the roadmap and exact-head Actions evidence remain authoritative.

## Owner workflow decision — 2026-12-07

- **Decision:** human reviews/approvals are optional owner feedback, not mandatory development or merge gates. Do not request reviewers or wait for unsolicited approval. The implementation agent performs full diff/spec/security review and owns tests/CI evidence. The repository owner may provide input at any point; incorporate it when supplied.
- **Protection remains:** active `Protect main` ruleset ID `28405301` requires pull requests, resolved review threads, four required CI contexts and prohibits deletion/non-fast-forward updates. `required_approving_review_count` is **0**. No ruleset, permission or bypass setting was changed.
- **Governance:** issue #36 (mandatory independent review proposal) is CLOSED as not planned. This does not authorize bypassing configured GitHub protections.

## Active task guard

- **Agent execution:** IN PROGRESS — fixing the final #41 touch-swipe browser acceptance failure on the existing PR #47 branch. This workspace has no independent coding-agent dispatch interface, so parallel coding subagents were not launched; independent GitHub Actions jobs run concurrently.
- **Scope:** #41 safe image/video handling, immutable originals, isolated media worker, inline derivatives, bounded video streaming and accessible browser slideshow/playback acceptance. Preserve the existing #53 importer and #39 durable-job work without duplicating their code.
- **Branch / PR:** `feature/41-safe-local-media` / [PR #47](https://github.com/gurpreetsingh0098/personal-intelligence-ecosystem/pull/47), OPEN / READY FOR REVIEW, targeting `main`.
- **Current branch head before this correction:** `32beb48975544d6bf7c4cd7de7aca05abf719115`; current main is `cfc4711f491c8f2e34c088a4ef269a4e77923750`. The branch was 65 commits ahead and zero behind main.
- **Exact-head CI:** run [#48204016627](https://github.com/gurpreetsingh0098/personal-intelligence-ecosystem/actions/runs/48204016627) failed only in Playwright: **7/8 browser tests passed** (all five Inbox tests, image upload-order/keyboard/reload, and fixture-backed VP9/WebM playback). The remaining touch-swipe test dispatched CDP coordinates based on the full slideshow container, whose center extended below the visible mobile viewport; the screenshot confirms the image stage was below the fold. The four other CI jobs passed, including TypeScript lint/format/typecheck/build, Python/Ruff, Windows AssetStore and Docker Compose (real media worker, derivative API path, paired DB/assets backup/restore). Infrastructure POC [#48204016616](https://github.com/gurpreetsingh0098/personal-intelligence-ecosystem/actions/runs/48204016616) passed all three jobs.
- **Corrective change:** scroll the actual slide image into view and use its visible bounding box for CDP touch coordinates; dispatch a progressive touch move; apply `touch-action: pan-y` to the viewer so horizontal swipes stay with the slideshow while vertical page scroll remains available.
- **In-flight operation:** commit the touch test/CSS fix and refreshed checkpoint, then require fresh exact-head CI and infrastructure proof. Do not treat the failed run as complete. No local Windows Docker Desktop, NAS durability drill, physical touch-device or live screen-reader test is claimed.
- **Remaining acceptance:** fresh exact-head checks, final diff/spec/security review, issue acceptance reconciliation and protected auto-merge. Do not advance #42 until #41 is merged and verified.
- **Next action:** inspect exact-head Actions results after the visible-image touch fix; once green, request protected squash auto-merge and verify the merge on main.


## Repository snapshot

- **Snapshot date:** 2026-12-09.
- **Default branch:** `main`.
- **Observed main head:** `cfc4711f491c8f2e34c088a4ef269a4e77923750`.
- **Merged foundation:** PRs #49, #50, #51, #46, #58, #56 and #66 are merged. #66 delivered isolated Playwright E2E infrastructure and #37 browser smoke acceptance.
- **Canonical main roadmap:** Priority 0 — WhatsApp-first visual personal library. Its specification, ADR 0017 and implementation plan are canonical on main from PR #56.
- **Repository boundary:** this checkpoint belongs only to PIE, not Folio / Local Design Library.

## Reconciled delivery state

### #40 — Recoverable capture removal

- **PR:** [#46](https://github.com/gurpreetsingh0098/personal-intelligence-ecosystem/pull/46), merged 2026-12-07 as `bbe011c2d208806e62f324f58b98c386d370af3b`.
- **Reconciled implementation head:** `433302fcbfcdb23ecc915b643374767638106ee8`.
- **Verification:** all four required CI jobs passed on that exact head in [run 47747755200](https://github.com/gurpreetsingh0098/personal-intelligence-ecosystem/actions/runs/47747755200). Issue #40 is CLOSED.
- **Safety:** uses the existing `deleted_at` lifecycle; preserves source provenance, asset rows and physical bytes. No permanent deletion was introduced.

### #41 — Safe local image/video processing

- **PR:** [#47](https://github.com/gurpreetsingh0098/personal-intelligence-ecosystem/pull/47), branch `feature/41-safe-local-media`, OPEN / DRAFT.
- **Implementation scope:** isolated no-egress media worker, immutable original uploads, bounded Pillow/FFmpeg processing, derivative metadata, fixed-MIME inline JPEG previews, bounded single-range video playback and ordered slideshow controls.
- **Verified implementation-base evidence:** exact-head CI [#48200053614](https://github.com/gurpreetsingh0098/personal-intelligence-ecosystem/actions/runs/48200053614) passed all five jobs; infrastructure POC [#48200053815](https://github.com/gurpreetsingh0098/personal-intelligence-ecosystem/actions/runs/48200053815) passed all three jobs. Docker Compose CI verified media-worker isolation, read-only asset volume, real image/VP9-WebM derivative processing, immutable original SHA-256, video byte-range delivery and paired backup/restore smoke.
- **Browser-acceptance attempt:** exact-head CI [#48204016627](https://github.com/gurpreetsingh0098/personal-intelligence-ecosystem/actions/runs/48204016627) passed 7/8 Playwright tests. The keyboard/reload image-order test and real fixture-backed VP9/WebM playback test passed; the touch test targeted coordinates derived from an offscreen container, so the expected second slide was not selected. TypeScript, Python/Ruff, Windows AssetStore and Docker Compose all passed; infrastructure POC [#48204016616](https://github.com/gurpreetsingh0098/personal-intelligence-ecosystem/actions/runs/48204016616) passed all three jobs.
- **Corrective change in progress:** derive swipe coordinates from the visible image after `scrollIntoViewIfNeeded()`, use progressive touch movement and declare `touch-action: pan-y` on the slideshow. Fresh exact-head checks are required.
- **Remaining gate:** fresh CI/infrastructure evidence on the visible-image touch fix, followed by full diff/spec/security review. No local Windows Docker, NAS durability, physical touch-device or live screen-reader check is claimed. Keep #42 gated until #41 is merged and verified.


### #37 — Playwright browser smoke coverage

- **Issue:** [#37](https://github.com/gurpreetsingh0098/personal-intelligence-ecosystem/issues/37), CLOSED 2026-12-09.
- **Implementation PR:** [#66](https://github.com/gurpreetsingh0098/personal-intelligence-ecosystem/pull/66), MERGED 2026-12-09 as `cfc4711f491c8f2e34c088a4ef269a4e77923750`.
- **Browser acceptance:** [CI #48192466055](https://github.com/gurpreetsingh0098/personal-intelligence-ecosystem/actions/runs/48192466055) passed all five Inbox browser tests on its exact code head. Current main-head CI [#48193528146](https://github.com/gurpreetsingh0098/personal-intelligence-ecosystem/actions/runs/48193528146) and infrastructure proof [#48193528150](https://github.com/gurpreetsingh0098/personal-intelligence-ecosystem/actions/runs/48193528150) passed.
- **Current use:** preserve the isolated Compose/E2E configuration for subsequent browser acceptance. Do not run E2E against normal application volumes.


### #52 / #53 — WhatsApp-first capture-to-visual library

- **#52 epic and #53/#54/#55 tickets:** OPEN. #53 import is P0; #54 local constrained AI is P0 after #53/#39; #55 optional live intake is P1.
- **Plan PR:** [#56](https://github.com/gurpreetsingh0098/personal-intelligence-ecosystem/pull/56), merged as `5182fbd43f23fb299b22ff2533c4a6a3d63f8aaf` on 2026-12-07. Its specification, ADR 0017 and implementation plan are canonical on main.
- **#53 implementation:** [PR #59](https://github.com/gurpreetsingh0098/personal-intelligence-ecosystem/pull/59), branch `feature/53-whatsapp-export-import`, OPEN / DRAFT, head `cf7ed4f240a4b9fafc551f7bab61fbc11f831335`. Parser and batch persistence/conversation identity are implemented; exact-head CI [#47851501826](https://github.com/gurpreetsingh0098/personal-intelligence-ecosystem/actions/runs/47851501826) passed four jobs and 106/106 tests. Broader acceptance and current-main reconciliation remain open.
- **Safety:** export-only acquisition; no WhatsApp session scraping, private endpoints or cloud archive parsing. ZIP parsing is bounded; preview is read-only; original media remains inert until #41 is accepted.
- **#42:** keep gated on #40/#41 and the stable #53 source-message contract.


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
