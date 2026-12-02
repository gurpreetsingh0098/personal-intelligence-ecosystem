# Playwright Browser Smoke Suite — Design

**Date:** 2026-12-02  
**Status:** Proposed implementation design for issue #37  
**Risk:** R1 — routine development tooling and test infrastructure  
**Repository baseline:** `main` at `7927bf3b6c07ab8def0969bd6d2b7bf6d8196a4e`

## Intent

Add a small, maintained browser-level regression suite for PIE's existing Inbox and capture journey. It must exercise the real Docker-served React app and real isolated API/database for a successful capture, while using controlled browser request interception only for failure-state assertions.

The suite is development-time tooling only. It must not ship in the runtime images, add a production service, or access the user's normal persistent volumes.

## Why this is needed

The current CI verifies TypeScript lint/format/typechecks/builds, MariaDB-backed API integration tests, Python processing, Docker health/migrations/HTTP smoke checks and Windows NTFS asset-store behavior. It does not exercise the real user journey in a browser.

The existing UI already exposes stable semantic landmarks:
- `Your inbox` page heading and `Inbox` navigation.
- A `New capture` button opening a dialog named `New capture`.
- `Link URL` and `Text or note` fields, plus `Save to inbox`.
- A visible error/retry state for inbox request failures.
- Focus restoration after the capture dialog is dismissed.

The production Docker deployment serves the React build from Nginx and proxies same-origin `/api/` and `/health/` requests to the API. The browser suite should cover that actual path, not only Vite mocks or component-level render tests.

## Approaches considered

### 1. Playwright Test against a disposable Compose stack — chosen

Use Microsoft's maintained `@playwright/test` runner, pinned as a root development dependency. Start the same application Compose stack with an E2E-only override that assigns unique MariaDB and asset volume names and a separate loopback port. Run one Chromium project against the running Nginx entry point. Capture traces/screenshots only on failure.

**Why:** verifies the real packaged frontend, Nginx proxy, API and database together; reuses the repository's Docker-first runtime and chosen browser-test framework. The isolation override is mandatory because the normal Compose file deliberately uses fixed persistent volume names.

### 2. Browser tests with every API request mocked — not sufficient as the primary suite

This is deterministic and fast, and request interception remains useful for the negative/error-state test. It would not prove that creating a note works through Nginx, the API, migrations and MariaDB.

### 3. Run Vite and a host-native API for all tests — not chosen

This skips the production Nginx route and does not validate the supported Docker deployment path. It may be useful for future fast UI-only tests, but it is not the first end-to-end gate.

## Design

### Dependency and compatibility

- Add only `@playwright/test` to the root `devDependencies`; do not add a second `playwright` package or a component-testing framework.
- Current release check on 2026-12-02: Playwright **1.65.2**, released December 1, 2026. npm metadata lists Apache-2.0. The official system requirements list Node.js 22.x, 24.x and 26.x; PIE uses Node >=24.
- Recheck the exact npm metadata, integrity, transitive dependency, licence and browser revision immediately before installation; pin the exact release and regenerate `package-lock.json` with npm. Never edit the lockfile manually.
- Install Chromium only for the initial suite. Multi-browser coverage is a later evidence-driven extension.

### Test locations and shape

- Put the config at `apps/web/playwright.config.ts` and tests under `apps/web/e2e/`. Existing Biome scripts already include `apps/`, so these files remain inside the current lint/format boundary.
- Add a dedicated E2E TypeScript project/config if needed so Playwright fixtures are typechecked without widening the production web build's current `src` include.
- Run one worker initially. Tests use unique text and do not assume records created by another test.
- Keep the API/database real for the successful capture test. Use `page.route` only to force a deterministic API error in the error/retry test.
- Use semantic locators (roles, labels and accessible names), web-first assertions and no brittle CSS selectors.

### Initial browser coverage

1. **Inbox shell:** open the Docker-served web entry point; wait for API readiness; assert the Inbox heading and primary navigation render.
2. **Real capture:** open the `New capture` dialog, enter a unique text note, save it, assert the created note is visible in the detail/list, reload and verify persistence through the real API/database.
3. **Dialog behavior and validation:** assert the dialog is accessible by role/name, `Escape` dismisses it and focus returns to its opener; an invalid non-empty URL remains invalid under native `type=url` validation and does not issue a capture request.
4. **Inbox failure/retry:** intercept one inbox request with a controlled 503 response, assert the accessible error/retry state, then allow the retry to reach the actual API.
5. **Responsive overflow:** at phone (390×844), tablet (768×1024) and desktop (1440×900) viewports, assert the core document does not exceed viewport width. These are smoke assertions, not a visual snapshot baseline.

### Compose isolation and safety

- Add `compose.e2e.yaml` as an override, not a modification of normal production volume names.
- Override `mariadb_data` and `asset_data` with names derived from `E2E_VOLUME_PREFIX`; CI uses a unique run/attempt prefix and a unique Compose project name.
- Supply a separate `infra/.env.e2e.example` with loopback binding and port 8081. The normal application remains on 8080 and normal named volumes remain untouched.
- The E2E cleanup command must use the same env file, project name and Compose file pair that started the stack. Only that E2E project and its explicitly named E2E volumes may be removed.
- Do not attach browser sessions to the user's everyday Chrome/Edge profile. Do not use production credentials or live external websites.
- Keep browser binaries, test reports and test output outside production images and runtime services. Existing `.gitignore` already excludes `playwright-report/` and `test-results/`; add the example env template exception without tracking the local env file.

### CI

- Add a dedicated `Playwright — browser smoke tests` job in `.github/workflows/ci.yml`.
- Use Node 24 and `npm ci`; install the pinned Chromium revision with `npx playwright install --with-deps chromium`.
- Create a disposable E2E env file, validate the combined Compose config, build/start the stack with health checks and migrations, run the suite against `http://127.0.0.1:8081`, and always tear down the uniquely named E2E stack/volumes.
- Upload `test-results/` and the HTML report on failure only. Pin the upload action to a reviewed immutable commit SHA, consistent with the existing workflow.
- Do not modify branch protection or repository permissions. Issue #36 remains the approval-gated route for changing which check contexts are required on `main`.

## Goals and non-goals

**Goals:** repeatable browser regression coverage; a real Docker-to-database capture path; deterministic failure-state checks; isolated and safe CI/local test data; diagnostics on failure.

**Non-goals:** visual screenshot baselines, cross-browser matrix, user authentication, mocked-only success tests, broad component tests, product UI redesign, in-product browser automation, production dependency changes or branch-protection changes.

## Constraints

- Preserve ADR 0006's first-party Inbox/capture behavior and ADR 0009's Docker-first runtime.
- Follow root `AGENTS.md`, `docs/BROWSER_QA.md`, `docs/OPEN_SOURCE_ADOPTION.md` and the autonomous development runbook.
- Do not add any runtime dependency or browser binary to production images.
- The normal named volumes `personal-intelligence_mariadb_data` and `personal-intelligence_asset_data` must never be mounted or removed by the E2E test project.
- Any production behavior change must follow strict red/green TDD. If tests reveal an existing UI defect, write and observe the failing test before changing the UI. If the suite is test-infrastructure-only and all existing behaviors already pass, do not manufacture a false red cycle; record that no production behavior was changed.

## Success criteria

Issue #37 acceptance criteria are met; the new E2E job is green on the exact PR head; a reviewer can inspect the browser test evidence and confirm no normal application data or production image is touched.
