# Asset lifecycle locks implementation plan

> **For agentic workers:** Use the Superpowers TDD workflow. Implement each task as one failing behavior test, verify the expected failure, implement the minimum behavior, and rerun the relevant test and broader suite.

**Goal:** Coordinate asset publication and future orphan collection through a cross-process per-object lock that works independently of the shared filesystem's lock semantics.

**Architecture:** Use MariaDB named locks through a pinned Kysely connection. Stage and hash uploads before publication; acquire the per-object lock before linking the file and keep it until the MariaDB asset row is inserted or a duplicate is resolved. Do not implement deletion in this plan.

**Tech Stack:** Node.js 24, TypeScript, Kysely 0.29.9, mysql2, MariaDB 11.8.10, Vitest 4.1.7, existing Node filesystem/streams/crypto APIs.

**Spec:** `docs/superpowers/specs/2026-11-30-asset-lifecycle-locks-design.md`

## Global Constraints

- MariaDB `assets` remains the single source of truth for object references.
- Every API process sharing the asset root must use the same MariaDB server and database/schema as the authoritative asset reference set.
- Use `GET_LOCK` and `RELEASE_LOCK` on the same pinned connection; never acquire the lock on one pool connection and run protected database queries on another.
- Lock acquisition is bounded to 10 seconds by default and fails closed.
- No new dependency, storage layout change, API DTO change, object deletion or metadata repair.
- Preserve current duplicate detection, upload size limit, SHA-256 verification and staging cleanup behavior.
- Do not claim NTFS or Docker Desktop validation from Linux CI.

## Files and responsibilities

- Create `apps/api/src/services/asset-lifecycle-lock.ts`: stable lock-name derivation, bounded acquisition, same-connection callback and guaranteed release/error handling.
- Modify `apps/api/src/services/asset-store.ts`: replace immediate `put` publication with `stage`, `publish` and `discard`.
- Modify `apps/api/src/services/asset-service.ts`: execute publish plus metadata persistence inside the per-object lock.
- Modify `apps/api/tests/asset-store.test.ts`: verify staging is invisible until publish and cleanup is reliable.
- Modify `apps/api/tests/captures.integration.test.ts`: prove lock contention/release across independent MariaDB pools and preserve upload/duplicate behavior.
- Modify `docs/decisions/0008-asset-lifecycle-and-durability.md`, `docs/ROADMAP.md` and `README.md`: record implementation and remaining gates.

## Review Focus

- Same digest from two API pools: only one protected critical section can execute at a time.
- Lock timeout: operation callback must not run and the caller must receive a clear error.
- Callback throws after acquiring: lock must still be released.
- MariaDB session drops: server-side session termination must release the lock; upload failure may leave only an orphan candidate for later reconciliation.
- Upload publication: no final object path exists before the lock is acquired; the metadata row is inserted before release.
- Duplicate metadata: object verification and duplicate lookup both happen while the lock is held.
- Stage cleanup: upload rejection, publication failure, duplicate handling and successful persistence all clean the staging file.
- Malformed storage key: reject before trying to derive a lock name.

---

### Task 1: MariaDB per-object lock primitive

**Files:**
- Create: `apps/api/src/services/asset-lifecycle-lock.ts`
- Test: `apps/api/tests/captures.integration.test.ts`

**Interface:**
- `withAssetObjectLock<T>(db, storageKey, operation, timeoutSeconds = 10): Promise<T>`
- `operation` receives the Kysely instance bound to the already-pinned connection.
- Export a typed timeout error; unexpected lock acquisition/release failures must also reject.

- [x] Write integration tests using two independent `createDatabase(appConfig)` pools: hold one lock, prove the second times out without running its callback, release the first, and prove the second can then acquire it.
- [x] Write a test proving a rejected callback does not leave the lock held.
- [x] Run the focused API test file and confirm the tests fail for the missing lock behavior.
- [x] Implement the lock helper with one `db.connection().execute` callback and `GET_LOCK` / `RELEASE_LOCK` calls through the supplied connection-bound Kysely instance.
- [x] Run the focused API test file and confirm both new tests pass.

### Task 2: Stage before publication

**Files:**
- Modify: `apps/api/src/services/asset-store.ts`
- Test: `apps/api/tests/asset-store.test.ts`
- Modify: `apps/api/tests/captures.integration.test.ts` (reconciliation fixture writes)

**Interface:**
- `stage(source, maxBytes): Promise<StagedAssetObject>`
- `publish(staged): Promise<StoredAssetObject>`
- `discard(staged): Promise<void>`

- [x] Add a test proving `stage` writes a private staging file but does not expose a published object.
- [x] Add a test proving `publish` publishes the digest object and `discard` removes the staging link.
- [x] Add a test proving oversized or interrupted staging leaves no temporary file.
- [x] Implement the staged contract, strict staging-token path validation and staged-byte checksum/size validation before publication.
- [x] Update test fixture writes to use the staged contract; remove the uncoordinated `put` writer method from `AssetStorage`.
- [x] Run asset-store unit tests and the API integration file.

### Task 3: Serialize production uploads

**Files:**
- Modify: `apps/api/src/services/asset-service.ts`
- Test: `apps/api/tests/captures.integration.test.ts`

- [x] Add/adjust integration coverage proving uploaded assets are published and persisted through the lock path, and duplicate upload still returns the existing row.
- [x] Stage the stream before lock acquisition.
- [x] Inside `withAssetObjectLock`, publish/verify the staged object and use the callback's pinned Kysely instance for insert and duplicate lookup.
- [x] Discard the staging file in a `finally` path whether publication, persistence or duplicate handling succeeds or fails.
- [x] Run the API integration suite and inspect output.

### Task 4: Record the protocol and verify the branch

**Files:**
- Modify: `docs/decisions/0008-asset-lifecycle-and-durability.md`
- Modify: `docs/ROADMAP.md`
- Modify: `README.md`

- [x] Record why MariaDB named locks were selected over filesystem lock packages, and the same-server constraint.
- [x] Mark the lock milestone complete only for the implemented publisher path; keep actual collector and filesystem validation unchecked.
- [x] Run `npm run lint`, `npm run format:check`, `npm run typecheck`, `npm run typecheck:contracts`, `npm run build` and `npm run test:api` through CI.
- [x] Inspect the exact GitHub Actions job and step logs for every failed check; do not claim unexecuted Windows/Docker tests passed.
- [x] Review the complete diff against the spec and keep the pull request in draft unless all CI checks pass.


## Remaining external acceptance gates

- [ ] Execute the Windows NTFS and Docker Desktop bind-mount/named-volume durability matrix from ADR 0008.
- [ ] Implement the durable grace-period journal and collector; add crash/race injection tests before any object unlink is enabled.
- [ ] Keep destructive cleanup disabled until the above evidence is recorded.
