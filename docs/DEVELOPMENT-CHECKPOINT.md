# Development Checkpoint — Personal Intelligence Ecosystem

> Recovery pointer. Reconcile this snapshot against live GitHub before resuming; canonical issue acceptance, the roadmap and exact-head Actions evidence remain authoritative.

## Owner workflow decision — 2026-12-07

- **Decision:** human reviews/approvals are optional owner feedback, not mandatory development or merge gates. Do not request reviewers or wait for unsolicited approval. The implementation agent performs full diff/spec/security review and owns tests/CI evidence. The repository owner may provide input at any point; incorporate it when supplied.
- **Protection remains:** active `Protect main` ruleset ID `28405301` requires pull requests, resolved review threads, four required CI contexts and prohibits deletion/non-fast-forward updates. `required_approving_review_count` is **0**. No ruleset, permission or bypass setting was changed.
- **Governance:** issue #36 (mandatory independent review proposal) is CLOSED as not planned. This does not authorize bypassing configured GitHub protections.

## Active task guard

- **Agent execution:** RUNNING — issue #37 Task 3: implement the actual Playwright browser smoke suite and isolated CI lifecycle on PR [#66](https://github.com/gurpreetsingh0098/personal-intelligence-ecosystem/pull/66). The dependency/isolation bootstrap is VERIFIED on exact checkpoint head `93b771522149e08fbc51188e851376f3f807ae0d`: standard CI [#48190816397](https://github.com/gurpreetsingh0098/personal-intelligence-ecosystem/actions/runs/48190816397) passed all four jobs, including Docker Compose build, readiness, backup/restore and cleanup; infrastructure proof [#48190816273](https://github.com/gurpreetsingh0098/personal-intelligence-ecosystem/actions/runs/48190816273) passed all three jobs.
- **Scope:** continue only issue #37 on `test/37-e2e-compose-isolation-20261208` / PR #66. Add `apps/web/playwright.config.ts`, `apps/web/e2e/inbox.spec.ts`, `apps/web/tsconfig.e2e.json`, root `test:e2e` and `typecheck:e2e` scripts, the dedicated isolated browser CI job, and local execution instructions in `docs/BROWSER_QA.md`. Keep tests against the actual Docker-served app/API/MariaDB for successful capture; intercept only a single inbox failure for retry-state coverage.
- **Constraints:** Node 24; exact `@playwright/test@1.65.2`; npm lockfile v3 remains npm-generated; development-only tooling; one Chromium worker; semantic locators; unique test data; no live third-party domains or personal browser profile. E2E Compose uses unique project/volume names and loopback port 8081. Cleanup must always use the same E2E env file, Compose pair and project; never touch normal `personal-intelligence_*` volumes. Production images/services/runtime dependencies stay unchanged. Do not expand protected required checks or alter rulesets.
- **Branch / PR:** `test/37-e2e-compose-isolation-20261208` / PR #66 (OPEN / DRAFT), targeting `main` at `5182fbd43f23fb299b22ff2533c4a6a3d63f8aaf`. Preserve the original planning branch `test/playwright-browser-smoke`.
- **In-flight operation:** browser suite implementation and review. Keep all work within this issue and PR; no separate branch or competing task.
- **Next action:** add tests first using the existing UI's real accessible labels and states; configure independent strict E2E typechecking; add unique per-run E2E Compose lifecycle and failure-only traces/screenshots in CI; run/reconcile exact-head CI and review the full diff. Keep PR #66 DRAFT until browser tests pass and issue #37 acceptance is demonstrably met. #41 and #53 browser acceptance remain separate follow-up work after the shared suite is merged.


## Repository snapshot

- **Snapshot date:** 2026-12-09.
- **Default branch:** `main`.
- **Observed main head:** `5182fbd43f23fb299b22ff2533c4a6a3d63f8aaf`.
- **Merged foundation:** PRs #49, #50, #51, #46, #58 and #56 are merged. #46 delivered recoverable removal; #58 made human review optional; #56 made the WhatsApp-first P0 roadmap canonical.
- **Canonical main roadmap:** Priority 0 — WhatsApp-first visual personal library. The specification, ADR 0017 and implementation plan are on main from PR #56.
- **Repository boundary:** this checkpoint belongs only to PIE, not Folio / Local Design Library.

## Reconciled delivery state

### #40 — Recoverable capture removal

- **PR:** [#46](https://github.com/gurpreetsingh0098/personal-intelligence-ecosystem/pull/46), merged 2026-12-07 as `bbe011c2d208806e62f324f58b98c386d370af3b`.
- **Reconciled implementation head:** `433302fcbfcdb23ecc915b643374767638106ee8`.
- **Verification:** all four required CI jobs passed on that exact head in [run 47747755200](https://github.com/gurpreetsingh0098/personal-intelligence-ecosystem/actions/runs/47747755200). Issue #40 is CLOSED.
- **Safety:** uses the existing `deleted_at` lifecycle; preserves source provenance, asset rows and physical bytes. No permanent deletion was introduced.

### #41 — Safe local image/video processing

- **PR:** [#47](https://github.com/gurpreetsingh0098/personal-intelligence-ecosystem/pull/47), branch `feature/41-safe-local-media`, OPEN / DRAFT.
- **Current checkpoint head:** `8e3f284ac2b99e07b1e70fb5ce1fbc7632d2242a`; the PR body records its reconciliation to current main `5182fbd43f23fb299b22ff2533c4a6a3d63f8aaf`.
- **Exact-head CI:** [#47935430936](https://github.com/gurpreetsing0098/personal-intelligence-ecosystem/actions/runs/47935430936) passed.
- **Infrastructure proof:** [#47935430664](https://github.com/gurpreetsing0098/personal-intelligence-ecosystem/actions/runs/47935430664) passed.
- **Remaining acceptance:** browser slideshow, responsive and accessibility evidence depends on #37. Originals remain immutable; unsupported originals remain attachments. Do not start #42 until #41 acceptance is complete.

### #37 — Playwright browser smoke coverage

- **Issue:** [#37](https://github.com/gurpreetsingh0098/personal-intelligence-ecosystem/issues/37), OPEN / P2. The design and implementation plan remain on the original planning branch `test/playwright-browser-smoke`; preserve that branch and its history.
- **Implementation PR:** [#66](https://github.com/gurpreetsingh0098/personal-intelligence-ecosystem/pull/66), branch `test/37-e2e-compose-isolation-20261208`, OPEN / DRAFT. Task 1 isolates the E2E MariaDB/asset volumes and loopback port 8081. Task 2 bootstrap now commits the npm-generated root dependency and lockfile; the temporary bootstrap workflow was removed.
- **Latest implementation commit:** `b0eac63b6cddb641f9448729570a4d14e8a9d567`. It adds the exact root dev pin `@playwright/test@1.65.2`, npm lockfile v3 metadata, and removes `.github/workflows/playwright-lockfile-bootstrap.yml`. The generated lock entry is Apache-2.0 with the verified npm integrity. No Playwright browser binaries, application runtime dependencies, app image or production services were changed.
- **Verification:** bootstrap generation and validation passed in [run 48190680229](https://github.com/gurpreetsingh0098/personal-intelligence-ecosystem/actions/runs/48190680229); initial artifact generation passed in [run 48168061028](https://github.com/gurpreetsingh0098/personal-intelligence-ecosystem/actions/runs/48168061028). The lockfile was inspected after commit. Exact-head four-job CI and infrastructure proof for the next checkpoint head remain to be reconciled. No local Node/npm, Docker, Playwright/browser or Windows-host command was run.
- **Remaining acceptance:** implement the actual Playwright config, strict E2E TypeScript project, Inbox/capture/dialog/error/retry/responsive browser specs, isolated CI lifecycle, cleanup and failure-only traces/screenshots. Do not call #37 complete until the actual browser suite passes on exact head.
- **Dependencies unblocked:** #41 safe-media browser slideshow and accessibility acceptance, plus #53 importer browser acceptance, can consume the shared browser suite after it exists and passes. Keep PR #47 and PR #59 draft until their own acceptance criteria are satisfied.


### #52 / #53 — WhatsApp-first capture-to-visual library

- **#52 epic and #53/#54/#55 tickets:** OPEN. #53 import is P0; #54 local constrained AI is P0 after #53/#39; #55 optional live intake is P1.
- **Plan PR:** [#56](https://github.com/gurpreetsingh0098/personal-intelligence-ecosystem/pull/56), MERGED as `5182fbd43f23fb299b22ff2533c4a6a3d63f8aaf` on 2026-12-07. Its WhatsApp-first specification, ADR 0017 and implementation plan are canonical on main.
- **#53 implementation:** [PR #59](https://github.com/gurpreetsingh0098/personal-intelligence-ecosystem/pull/59), branch `feature/53-whatsapp-export-import`, OPEN / DRAFT, head `cf7ed4f240a4b9fafc551f7bab61fbc11f831335`. Task 1 parser and Task 2 persistence/conversation identity are marked complete in the branch checkpoint; exact-head CI [#47851501826](https://github.com/gurpreetsingh0098/personal-intelligence-ecosystem/actions/runs/47851501826) passed all four jobs (106/106 tests across five files). Broader #53 acceptance remains open.
- **Safety:** preserve export-only acquisition; no WhatsApp session scraping, private endpoints or cloud archive parsing. ZIP parsing remains bounded; preview is read-only; original media remains inert attachment data until #41 accepts safe inline processing.
- **#42:** keep gated on accepted #40/#41 foundations and the stable #53 source-message contract.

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
