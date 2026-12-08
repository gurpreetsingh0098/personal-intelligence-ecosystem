# Development Checkpoint — Personal Intelligence Ecosystem

> Recovery pointer. Reconcile this snapshot against live GitHub before resuming; canonical issue acceptance, the roadmap and exact-head Actions evidence remain authoritative.

## Owner workflow decision — 2026-12-07

- **Decision:** human reviews/approvals are optional owner feedback, not mandatory development or merge gates. Do not request reviewers or wait for unsolicited approval. The implementation agent performs full diff/spec/security review and owns tests/CI evidence. The repository owner may provide input at any point; incorporate it when supplied.
- **Protection remains:** active `Protect main` ruleset ID `28405301` requires pull requests, resolved review threads, four required CI contexts and prohibits deletion/non-fast-forward updates. `required_approving_review_count` is **0**. No ruleset, permission or bypass setting was changed.
- **Governance:** issue #36 (mandatory independent review proposal) is CLOSED as not planned. This does not authorize bypassing configured GitHub protections.

## Active task guard

- **Agent execution:** WAITING — EXTERNAL — issue #37's isolated Compose foundation and Playwright dependency bootstrap are complete as verified implementation slices on PR [#66](https://github.com/gurpreetsingh0098/personal-intelligence-ecosystem/pull/66). The latest implementation commit is `b0eac63b6cddb641f9448729570a4d14e8a9d567`; the branch head and exact-head CI must be reconciled after this checkpoint update.
- **Scope completed:** Task 1 keeps E2E MariaDB and asset volumes isolated and binds the web app to loopback port 8081. The lockfile bootstrap used Node 24/npm to generate—not hand-edit—the pinned root `@playwright/test@1.65.2` dev dependency and npm lockfile v3. Locked metadata verified: Apache-2.0, Playwright 1.65.2, integrity `sha512-YCNiTHPXCL7V3SOXfjAW27WcmwhqtInvsSbz8by1nRKZ7n6/GGgZfXtEx2ALLs+yUpiMptPFCT9V4HskTVw8Tg==`, 336 lockfile package entries.
- **Bootstrap evidence:** initial artifact run [#48168061028](https://github.com/gurpreetsingh0098/personal-intelligence-ecosystem/actions/runs/48168061028) passed and uploaded artifact `playwright-lockfile-bootstrap` (artifact ID `16220541653`, SHA-256 `4437a87a5698666603742c43f660a8c61d852a778bfbfc2503b25d494481a174`). The follow-up commit workflow [#48190680229](https://github.com/gurpreetsingh0098/personal-intelligence-ecosystem/actions/runs/48190680229) passed; it reran the npm generation, committed `package.json` and `package-lock.json`, then removed its temporary workflow. Commit `b0eac63b6cddb641f9448729570a4d14e8a9d567` contains those two files and deletes `.github/workflows/playwright-lockfile-bootstrap.yml`.
- **Branch / PR:** `test/37-e2e-compose-isolation-20261208` / PR #66 (OPEN / DRAFT), based on `main` at `5182fbd43f23fb299b22ff2533c4a6a3d63f8aaf`. Keep the original planning branch `test/playwright-browser-smoke` unchanged.
- **In-flight operation:** none. The temporary bootstrap workflow is gone. GitHub Actions CI and infrastructure proof need to pass on the updated PR head before the dependency slice is called verified on the final head.
- **Next action:** after exact-head checks are reconciled, add `apps/web/playwright.config.ts`, `apps/web/e2e/inbox.spec.ts` and `apps/web/tsconfig.e2e.json`; add root `test:e2e` and `typecheck:e2e` scripts; use semantic locators and web-first assertions against the real Docker-served Inbox/capture journey. Then add the isolated browser CI lifecycle and failure-only diagnostics. Keep PR #66 DRAFT; do not claim browser acceptance until the suite passes.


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
