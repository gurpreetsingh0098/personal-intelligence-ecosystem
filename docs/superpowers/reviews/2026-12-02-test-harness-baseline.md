# Test Harness Baseline Audit

**Date:** 2026-12-02
**Repository:** `gurpreetsingh0098/personal-intelligence-ecosystem`
**Baseline branch:** `main`
**Scope:** Current automated test and browser-verification capabilities for the autonomous development lifecycle.

## Inventory

The current test tree contains five test files with 78 explicit test declarations:

| Suite | Declarations | Coverage observed |
|---|---:|---|
| `apps/api/tests/asset-gc-options.test.ts` | 5 | Safe defaults, supported option forms, invalid/duplicate flags and destructive flag rejection. |
| `apps/api/tests/asset-store.test.ts` | 11 | Content-addressed storage, SHA-256 verification, oversized streams, staging cleanup, malformed keys, bounded enumeration and file/stream failure behavior. |
| `apps/api/tests/captures.integration.test.ts` | 48 | MariaDB-backed API health, capture validation, canonical URL deduplication, idempotency, webpage extraction/provenance, creator identity/attribution, asset lifecycle, lock and reconciliation/GC preview behavior. |
| `services/processor/tests/test_health.py` | 3 | Processor health/readiness endpoint behavior. |
| `services/processor/tests/test_web_acquisition.py` | 11 | HTML extraction, JSON-LD parsing constraints and unsafe destination/SSRF rejection. |

The declaration count is a source inventory, not a coverage percentage. Parameterized cases, helper assertions and runtime execution counts can differ.

## CI mapping

The root CI workflow has four jobs:
- TypeScript: npm ci, Biome lint/format, API/web/contracts typechecks, API/web builds and MariaDB-backed API integration tests.
- Python: Ruff lint/format, processor pytest suite and module compilation.
- Docker Compose: config validation, image builds, service health/migration startup, HTTP smoke tests and paired database/asset backup-restore smoke test.
- Windows asset-store: asset storage tests on NTFS.

The current successful workflow run associated with PR #35 before the latest documentation-only amendments demonstrated these four job paths. The latest PR head must be rechecked separately before any completion claim.

## Gaps

1. **Frontend unit/component tests:** no web test files or frontend test runner are present.
2. **Browser E2E:** `docs/BROWSER_QA.md` confirms Playwright CLI is the interactive inspection tool but Playwright Test, its configuration and a maintained E2E suite are not installed.
3. **Core product journeys:** end-to-end browser coverage for Inbox, capture, content detail, creators and mobile/keyboard interactions remains absent.
4. **Workflow runner behavior:** no autonomous lifecycle runner exists yet, so stage transition, duplicate event, cancellation, resumption, retry-budget and audit-replay tests cannot be written against production code today.
5. **Issue/PR template validation:** the three YAML issue forms were syntax-parsed with PyYAML in this task, but the CI workflow does not currently validate the GitHub issue-form schema.
6. **Metrics:** no stable test coverage or flaky-test telemetry baseline is recorded.

## Decisions

- Do not introduce Playwright Test until a first useful deterministic browser suite, browser config, pinned dependency/lockfile and CI job can be added together as specified in `docs/BROWSER_QA.md`.
- Do not create synthetic orchestration tests until a concrete state model/runner exists. At that point, require tests for legal transitions, idempotency, duplicate delivery, cancellation, retries, interruption/restart, stale branch heads and reviewer rejection.
- Keep the current API/Python/Compose/Windows test suites authoritative; do not add a competing linter, formatter or test framework.
- Track frontend coverage as a focused future milestone rather than adding a broad test dependency for documentation templates.

## Exit status

**Inventory:** complete.

**Test-first evidence contract:** documented in `docs/AUTONOMOUS_DEVELOPMENT_WORKFLOW.md`.

**Branch/worktree isolation and safe retry/recovery rules:** documented.

**Unfinished:** frontend/browser E2E, workflow-runner state tests and CI validation of GitHub issue-form schemas. These require separate justified implementation slices.
