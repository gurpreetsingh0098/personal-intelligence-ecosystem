# Asset orphan journal and dry-run implementation plan

> Follow the repository TDD workflow: add behavior tests first, confirm the intended failure on CI, then implement the minimum safe behavior and rerun the complete workflow.

**Goal:** Track unreferenced content-addressed objects durably and provide a bounded grace-period preview without enabling deletion.

**Architecture:** MariaDB `asset_gc_candidates` stores first-seen/last-seen metadata. The existing `assets` table remains the only liveness authority. Both observation and preview coordinate per object using `withAssetObjectLock()`, the same MariaDB named lock as uploads.

**Spec:** `docs/superpowers/specs/2026-11-30-asset-gc-journal-design.md`

## Global constraints

- No new runtime dependency; evaluate reuse first.
- No second reference authority or ref-count.
- All processes sharing the asset root use the same MariaDB server and database/schema.
- Do not change the published object layout or public asset DTOs.
- Do not add any unlink/delete path, even behind a feature flag.
- Observe may mutate only the candidate journal.
- Dry-run may read the journal, object metadata and references; it must not mutate journal rows, assets or files.
- No staging cleanup or repair.
- Do not infer Windows/Docker Desktop durability from Linux CI.

## Tasks

### Task 1 — Durable journal schema

- [x] Evaluate `@adhd/sox-blob-store` 0.2.11 MIT and `cacache` 21.0.2 ISC; record why direct adoption would introduce a second reference authority.
- [x] Add migration `003_asset_gc_candidates` with first-seen, last-seen and byte-size columns.
- [x] Add the typed Kysely table shape.

### Task 2 — Lock-coordinated observation

- [x] Add bounded object inventory and time/lock budgets.
- [x] Acquire the existing per-object lock before rechecking the object and MariaDB references.
- [x] Insert a candidate on first observation; preserve first-seen while refreshing last-seen on later observations.
- [x] Clear candidate rows when an observed object is missing or referenced.
- [x] Report incomplete filesystem/time/lock coverage.
- [x] Add isolated tests for first-seen stability, existing references and bounded inventory.

### Task 3 — Read-only grace-period preview

- [x] Add bounded journal enumeration with max+1 truncation detection.
- [x] Reload each candidate under lock; recheck the object and live reference.
- [x] Report waiting and eligible candidates based on first-seen plus grace period.
- [x] Do not update the journal or filesystem during preview.
- [x] Add regression coverage proving eligible preview does not modify journal timestamps or file existence.

### Task 4 — Publisher coordination

- [x] Reset a candidate's grace clock when publishing an object key that already has a candidate.
- [x] Clear the candidate when an asset reference is committed or a duplicate is resolved.
- [x] Test that a successful upload promotes the candidate into a live reference and clears the journal row.

### Task 5 — CLI and documentation

- [x] Add `assets:gc` CLI with `dry-run` as default and explicit `observe` mode.
- [x] Reject unknown options, including any delete switch.
- [x] Add CLI parsing tests for defaults, valid bounds and destructive/unknown options.
- [x] Document migration, observe and dry-run commands, open-source choices and safety boundary.
- [x] Inspect GitHub Actions logs for all failures and verify the final PR head.

## Remaining gates before any collector

- [ ] Audit every writer/import/restore path to ensure it uses the same per-object lock and same MariaDB schema.
- [ ] Implement a durable collector only after explicit design/review; final reference query and unlink must occur under the same object lock.
- [ ] Add publisher/collector race and process-termination injection tests.
- [ ] Execute the Windows NTFS, Docker Desktop bind-mount and named-volume durability matrix.
- [ ] Keep destructive cleanup disabled until all gates above pass.
