# Development Checkpoint — Personal Intelligence Ecosystem

> Recovery pointer. Reconcile this snapshot against live GitHub before resuming; canonical issue acceptance, the roadmap and exact-head Actions evidence remain authoritative.

## Owner workflow decision — 2026-12-07

- **Decision:** human reviews/approvals are optional owner feedback, not mandatory development or merge gates. Do not request reviewers or wait for unsolicited approval. The implementation agent performs full diff/spec/security review and owns tests/CI evidence. The repository owner may provide input at any point; incorporate it when supplied.
- **Protection remains:** active `Protect main` ruleset ID `28405301` requires pull requests, resolved review threads, four required CI contexts and prohibits deletion/non-fast-forward updates. `required_approving_review_count` is **0**. No ruleset, permission or bypass setting was changed.
- **Governance:** issue #36 (mandatory independent review proposal) is CLOSED as not planned. This does not authorize bypassing configured GitHub protections.

## Active task guard

- **Agent execution:** IMPLEMENTED — UNVERIFIED — issue #37 Task 3 is committed in implementation commit ce61bc74cef33fa194a3d3010ae53d40c2087d3c on PR #66. Five actual browser scenarios, strict E2E typechecking and isolated CI lifecycle are present; exact-head verification is pending.
- **Scope:** adds apps/web/playwright.config.ts, five semantic browser tests in apps/web/e2e/inbox.spec.ts, strict apps/web/tsconfig.e2e.json, root test:e2e/typecheck:e2e scripts, a dedicated isolated Playwright CI job, and Windows PowerShell instructions in docs/BROWSER_QA.md.
- **Safety:** successful note creation uses the real Docker/Nginx/API/MariaDB path. Only the one-time Inbox failure is intercepted; retry continues to the real API. The CI job uses unique pie-e2e project and volume names derived from the GitHub run ID and attempt, port 8081, test-only credentials and an always-run down --volumes that includes the same E2E env file and Compose override. Normal personal-intelligence_* volumes and the four existing protected check contexts are untouched. Playwright remains development-only; runtime images/services are unchanged.
- **Verification prerequisite:** lockfile bootstrap Task 2 and Compose isolation Task 1 were verified on prior exact head 93b771522149e08fbc51188e851376f3f807ae0d: standard CI #48190816397 passed all four jobs, including Docker Compose build, readiness, backup/restore and cleanup; infrastructure proof #48190816273 passed all three jobs. Those are not browser-suite evidence.
- **Branch / PR:** test/37-e2e-compose-isolation-20261208 / PR #66 (OPEN / DRAFT), targeting main at 5182fbd43f23fb299b22ff2533c4a6a3d63f8aaf. Preserve the original planning branch test/playwright-browser-smoke.
- **In-flight operation:** actual Playwright CI, strict E2E typecheck, Chromium smoke and final diff review. If a job fails, inspect its actual logs and diagnostics before changing code. No local browser/Windows-host run is claimed.
- **Next action:** reconcile all Actions jobs on the resulting exact PR head, fix observed failures, and run the full issue #37 acceptance review. Keep PR #66 DRAFT until browser tests pass. #41 and #53 browser acceptance remain separate follow-up work after the shared suite is integrated.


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

- **Issue:** #37, OPEN / P2. The design and plan remain on the original planning branch test/playwright-browser-smoke; preserve that branch.
- **Implementation PR:** #66, branch test/37-e2e-compose-isolation-20261208, OPEN / DRAFT. Task 1 adds isolated MariaDB/asset volume names and loopback port 8081. Task 2 adds the exact root dev pin @playwright/test 1.65.2 and npm-generated lockfile v3 (Apache-2.0, verified integrity); the temporary bootstrap workflow was removed.
- **Task 3 implementation:** adds the Chromium-only Playwright config, strict E2E TypeScript project, Inbox shell/text-persistence/dialog/focus/native-URL-validation/error-retry/responsive-overflow coverage, root test/typecheck scripts, isolated E2E CI job and PowerShell local QA instructions. The real successful capture path reaches the Docker-served app, Nginx, API and MariaDB. Only the first Inbox read is mocked to verify recovery.
- **Safety:** each CI attempt uses a unique E2E Compose project and explicit MariaDB/asset volume prefix plus port 8081. Logs and artifact upload are failure-only. Cleanup runs always and uses the exact same E2E env and two-file Compose command. No normal named app volume is mounted or removed; no production image/service/runtime dependency changes.
- **Verification:** the dependency/isolation baseline passed on exact head 93b771522149e08fbc51188e851376f3f807ae0d (standard CI #48190816397 and infrastructure proof #48190816273). The new browser suite commit ce61bc74cef33fa194a3d3010ae53d40c2087d3c has not yet produced an Actions run through the Git ref update; this checkpoint update is being committed through the repository Contents API so GitHub emits the normal PR synchronization event. The browser suite remains IMPLEMENTED — UNVERIFIED until every new exact-head job passes. No local browser/Windows-host run is claimed.
- **Remaining acceptance:** verify five browser scenarios, typecheck, exact-head CI, E2E cleanup and failure-only diagnostics; inspect the full diff and confirm no new required branch-protection check. Keep #37 incomplete until the actual Playwright job passes.
- **Dependencies:** #41 safe-media browser slideshow/accessibility and #53 importer browser acceptance can use this shared suite after it is verified and integrated; their own acceptance remains separate. Keep PR #47 and PR #59 draft.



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
