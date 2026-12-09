# Development Checkpoint — Personal Intelligence Ecosystem

> Recovery pointer. Reconcile this snapshot against live GitHub before resuming; canonical issue acceptance, the roadmap and exact-head Actions evidence remain authoritative.

## Owner workflow decision — 2026-12-07

- **Decision:** human reviews/approvals are optional owner feedback, not mandatory development or merge gates. Do not request reviewers or wait for unsolicited approval. The implementation agent performs full diff/spec/security review and owns tests/CI evidence. The repository owner may provide input at any point; incorporate it when supplied.
- **Protection remains:** active `Protect main` ruleset ID `28405301` requires pull requests, resolved review threads, four required CI contexts and prohibits deletion/non-fast-forward updates. `required_approving_review_count` is **0**. No ruleset, permission or bypass setting was changed.
- **Governance:** issue #36 (mandatory independent review proposal) is CLOSED as not planned. This does not authorize bypassing configured GitHub protections.

## Active task guard

- **Agent execution:** WAITING — EXTERNAL — the parser-only delivery slice for issue #43 is implemented and verified on exact head `8b422ba93f64291053840ab3c807c9648980700a`. Draft [PR #68](https://github.com/gurpreetsingh0098/personal-intelligence-ecosystem/pull/68) intentionally waits for the dependent #42 Wall renderer before final provider integration.
- **Completed scope:** deterministic URL classification and canonicalization for public Instagram post/carousel/Reel paths and current/legacy Threads post and short-link paths; exact submitted URL preserved; strict supported-host/path and HTTP(S) validation; spoofed hosts, credentials, custom ports, unsupported routes and malformed IDs rejected.
- **Branch / PR:** `feature/43-meta-provider-adapter` / [PR #68](https://github.com/gurpreetsingh0098/personal-intelligence-ecosystem/pull/68), OPEN / DRAFT, targeting `main`. Four changed paths: the provider parser, fixture-driven unit tests, URL case fixtures and this checkpoint.
- **Exact-head verification:** [CI run #48217650704](https://github.com/gurpreetsingh0098/personal-intelligence-ecosystem/actions/runs/48217650704) passed all **5/5 jobs** on `8b422ba93f64291053840ab3c807c9648980700a`: TypeScript Biome lint/format, API/web/contracts typechecks and builds, **95/95 API tests across four files** (including **29 Meta parser cases**), Python Ruff/tests, Windows AssetStore regression, Docker Compose build/readiness and paired MariaDB/asset backup-restore, plus isolated Playwright **5/5** browser tests and successful E2E teardown.
- **Test-first / correction evidence:** [run #48209476868](https://github.com/gurpreetsingh0098/personal-intelligence-ecosystem/actions/runs/48209476868) was the expected red phase before the parser existed. First implementation run [#48209779269](https://github.com/gurpreetsingh0098/personal-intelligence-ecosystem/actions/runs/48209779269) exposed a Biome formatting gate in the new parser; the repository formatting was applied, and the current exact-head run passed the full suite. The rejected shortcode fixture now uses a three-character value below the parser's four-character minimum.
- **Review / reuse:** reviewed the complete PR diff against issue #43 and repository security rules. Uses only Node's standard-library `URL` parser and an explicit host/path allowlist; no new package, live Meta requests, external media fetch, session access, embed HTML injection, migration, contract or UI change. Original and canonical URLs remain separate.
- **Policy boundary:** Meta's public oEmbed API and its current limits/field deprecations were reviewed for later integration. Returned provider HTML remains untrusted; this parser-only PR does not call oEmbed or render provider content.
- **Dependencies / next action:** keep #68 Draft and issue #43 open. Final Threads contract/persistence must be sequenced with #39/#53; official oEmbed client, cache/rate-limit, isolated rendering/CSP, activation lifecycle and unavailable fallbacks follow the #42 Wall implementation. Do not start #42 until #41 is merged/accepted and the #53 source-message contract is stable. No agent implementation or GitHub write is currently in flight.

## Repository snapshot

- **Snapshot date:** 2026-12-09.
- **Default branch:** `main`.
- **Observed main head:** `cfc4711f491c8f2e34c088a4ef269a4e77923750`.
- **Merged foundation:** PRs #49, #50, #51, #46, #58, #56 and #66 are merged. #66 delivered isolated Playwright E2E infrastructure; #46 delivered recoverable removal; #56 made the WhatsApp-first P0 roadmap canonical.
- **Canonical main roadmap:** Priority 0 — WhatsApp-first visual personal library. The specification, ADR 0017 and implementation plan are on main from PR #56.
- **Repository boundary:** this checkpoint belongs only to PIE, not Folio / Local Design Library.

## Reconciled delivery state

### #40 — Recoverable capture removal

- **PR:** [#46](https://github.com/gurpreetsingh0098/personal-intelligence-ecosystem/pull/46), merged 2026-12-07 as `bbe011c2d208806e62f324f58b98c386d370af3b`.
- **Reconciled implementation head:** `433302fcbfcdb23ecc915b643374767638106ee8`.
- **Verification:** all four required CI jobs passed on that exact head in [run 47747755200](https://github.com/gurpreetsingh0098/personal-intelligence-ecosystem/actions/runs/47747755200). Issue #40 is CLOSED.
- **Safety:** uses the existing `deleted_at` lifecycle; preserves source provenance, asset rows and physical bytes. No permanent deletion was introduced.

### #41 — Safe local image/video previews

- **Issue:** [#41](https://github.com/gurpreetsingh0098/personal-intelligence-ecosystem/issues/41), OPEN.
- **PR:** [#47](https://github.com/gurpreetsingh0098/personal-intelligence-ecosystem/pull/47), OPEN / READY FOR REVIEW / CLEAN; head `d1d0b1b9edbccc5b20b2f1304438f3387135f7f5`; 67 commits ahead and zero behind main at last comparison.
- **Exact-head verification:** CI [#48205234312](https://github.com/gurpreetsing0098/personal-intelligence-ecosystem/actions/runs/48205234312) passed all five jobs, including Playwright touch/video, Windows AssetStore, Docker/media/paired backup-restore, TypeScript and Python. Infrastructure [#48205234384](https://github.com/gurpreetsing0098/personal-intelligence-ecosystem/actions/runs/48205234384) passed MariaDB/Kysely migrations, native vector search and BullMQ/Valkey AOF recovery.
- **State:** VERIFIED — NOT MERGED. Auto-merge was rejected because GitHub reports a clean PR with no pending requirement. Repository policy requires owner authorization before an immediate merge; no protection was bypassed and no merge was attempted.


### #37 — Playwright browser smoke coverage

- **Issue:** [#37](https://github.com/gurpreetsingh0098/personal-intelligence-ecosystem/issues/37), CLOSED.
- **Implementation PR:** [#66](https://github.com/gurpreetsingh0098/personal-intelligence-ecosystem/pull/66), MERGED as `cfc4711f491c8f2e34c088a4ef269a4e77923750`.
- **Current main:** `cfc4711f491c8f2e34c088a4ef269a4e77923750`; the merged #66 E2E infrastructure is part of this head.


### #43 — Official Instagram and Threads adapter groundwork

- **Issue:** [#43](https://github.com/gurpreetsingh0098/personal-intelligence-ecosystem/issues/43), OPEN; full oEmbed/rendering acceptance remains dependent on #42.
- **PR:** [#68](https://github.com/gurpreetsingh0098/personal-intelligence-ecosystem/pull/68), branch `feature/43-meta-provider-adapter`, OPEN / DRAFT; verified parser head `8b422ba93f64291053840ab3c807c9648980700a`.
- **Exact-head CI:** [#48217650704](https://github.com/gurpreetsingh0098/personal-intelligence-ecosystem/actions/runs/48217650704) passed all five jobs. API Vitest: 95/95 across four files, including 29 Meta URL parser cases; Playwright: 5/5. Docker backup/restore, Python/Ruff and Windows AssetStore jobs passed.
- **Implementation:** standard-library URL parser; exact allowlist for Instagram and current/legacy Threads hosts; supported post/Reel/short-link patterns; source URL and canonical URL retained independently; invalid schemes, credentials, custom ports, spoofed hosts and unsupported paths rejected.
- **Reuse/security:** no added dependency, network fetch, account/session access, remote media download or trusted HTML rendering. Meta's official oEmbed documentation and rate/field constraints are recorded in issue #43 and PR #68; provider response HTML remains untrusted.
- **Not yet delivered:** shared Threads platform contract/persistence, oEmbed client and cache, rate limiting, sandbox/CSP, iframe lifecycle, user activation and graceful provider-failure UX. Keep those gated on #39/#53 sequencing and #42's Wall renderer; keep PR #68 Draft.

### #52 / #53 — WhatsApp-first capture-to-visual library

- **#52 epic and #53/#54/#55 tickets:** OPEN. #53 import is P0; #54 local constrained AI is P0 after #53/#39; #55 optional live intake is P1.
- **Plan PR:** [#56](https://github.com/gurpreetsingh0098/personal-intelligence-ecosystem/pull/56), MERGED as `5182fbd43f23fb299b22ff2533c4a6a3d63f8aaf` on 2026-12-07. Its WhatsApp-first specification, ADR 0017 and implementation plan are canonical on main.
- **#53 implementation:** [PR #59](https://github.com/gurpreetsingh0098/personal-intelligence-ecosystem/pull/59), branch `feature/53-whatsapp-export-import`, OPEN / DRAFT, head `cf7ed4f240a4b9fafc551f7bab61fbc11f831335`. Task 1 parser and Task 2 persistence/conversation identity are marked complete in the branch checkpoint; exact-head CI [#47851501826](https://github.com/gurpreetsingh0098/personal-intelligence-ecosystem/actions/runs/47851501826) passed all four jobs (106/106 tests across five files). Broader #53 acceptance remains open.
- **Safety:** preserve export-only acquisition; no WhatsApp session scraping, private endpoints or cloud archive parsing. ZIP parsing remains bounded; preview is read-only; original media remains inert attachment data until #41 accepts safe inline processing.
- **#42:** keep gated on accepted #40/#41 foundations and the stable #53 source-message contract.

## Other open work

- [PR #67](https://github.com/gurpreetsingh0098/personal-intelligence-ecosystem/pull/67) — fixture-driven YouTube URL adapter groundwork, OPEN / DRAFT; exact implementation head `871f5883f47f6d0f090d2179da05702e8d60f09a`, CI #48208885517 passed all five jobs. Final player/card integration remains gated on #42.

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
