# ADR 0008: Asset lifecycle, orphan collection and local-volume durability

- Status: Accepted for read-only reconciliation, serialized publishing, durable candidate observation and dry-run preview; destructive GC remains proposed
- Date: 2026-11-30
- Scope: Follow-up to ADR 0007; no storage format or API behavior changes in this decision

## Context

ADR 0007 introduced a local content-addressed asset store. Original bytes are published at a deterministic SHA-256 key and metadata references them from the MariaDB `assets` table. Equal byte streams can be referenced by multiple content rows. Publishing a file and inserting its metadata cannot be one atomic transaction across a filesystem and MariaDB.

The current upload path can therefore leave a physical object without a metadata row if the database write fails after publication. Parent content deletion also cascades metadata rows without deleting object files. Deleting a file from an upload error handler is unsafe: another concurrent upload or existing content row may reference the same digest.

The store also relies on filesystem semantics (staging, sync, hard-link publication, directory creation and cleanup) that GitHub-hosted Linux CI does not establish for Windows NTFS, Docker Desktop bind mounts or named volumes.

## Open-source and platform evaluation

Search date: 2026-11-30.

| Candidate | Evidence / fit | Decision |
|---|---|---|
| Node.js built-in filesystem, streams and crypto | Already used by `LocalAssetStore`; exposes streaming, file handles, `fsync`, hard links and directory enumeration without another runtime dependency. | ADOPT for the local adapter; add narrowly scoped lifecycle operations. Validate behavior on the actual Windows/Docker target. |
| [tus-node-server](https://github.com/tus/tus-node-server) / [tus protocol](https://tus.io/) | Supports resumable uploads, but does not solve cross-store metadata/object lifecycle or safe orphan collection. | DEFER; revisit only when interrupted large uploads are a demonstrated requirement. |
| S3-compatible object storage | Can provide lifecycle policies and object-store durability, but adds a service and changes the single-machine local-first operational model. | DEFER; keep the existing adapter boundary. |
| [The Update Framework (TUF)](https://github.com/theupdateframework/python-tuf) | Addresses secure software update metadata, not content-addressed user asset garbage collection. | REJECT as unrelated. |
| [OpenContainers distribution / ORAS](https://github.com/oras-project/oras) | OCI artifact stores and registries solve a different distribution/indexing problem and do not provide the desired MariaDB reference transaction. | REJECT as unnecessary for this local asset lifecycle. |
| [cacache](https://github.com/npm/cacache) 21.0.2 | Mature ISC-licensed Node cache with content-addressing, verification and cache garbage collection. Its own append-only cache index defines liveness; it does not read our MariaDB `assets` references, and adopting it would introduce a second index that must be kept consistent. | REJECT as the asset-store backend; retain as a reference implementation for cache integrity/concurrency patterns. |
| [@adhd/sox-blob-store](https://www.npmjs.com/package/@adhd/sox-blob-store) 0.2.11 | MIT-licensed Node content-addressed store with staged writes, read-handle guard and mark-and-sweep GC with grace period/cross-process sweep coordination. Its documented `refs`, `blob_meta` and `gc_runs` tables use `@adhd/sox-store-adapter`, whose documented backends are SQLite or Turso rather than this app's MariaDB schema. | REJECT as a direct backend; adopting it would create a second reference authority or require maintaining an unverified MariaDB adapter. Reuse the safety concepts while keeping `assets` authoritative. |


No additional dependency is justified. The critical requirement is a cross-resource lifecycle protocol, not a more elaborate upload parser or object-store SDK.

## Decision

### 1. Keep MariaDB as the reference authority

The `assets` table remains the authoritative set of live references. Physical object existence alone never implies liveness, and the collector must not trust a process-local reference counter.

Do not add a denormalized reference count until measurements show that a grouped database query is insufficient. A count would introduce a second consistency invariant across insert, duplicate handling, parent cascade, restore and future asset reassignment.

### 2. Proposed two-phase, grace-period collector (not implemented)

The collector is a maintenance operation, not part of upload or delete request handling.

1. Enumerate only valid object paths under `objects/sha256/<prefix>/<digest>`. Never follow symlinks; reject malformed prefixes, digest names and non-regular files.
2. For each candidate, query MariaDB for a live `assets.storage_key` reference. A key with one or more rows is live and must never be removed.
3. For an unreferenced candidate, record a first-seen time in a durable local collector journal (or equivalent database maintenance record) and leave the object untouched.
4. On a later pass after a configurable grace period, re-check the MariaDB reference immediately before removal. If a reference exists, clear the candidate record. If the object is still unreferenced, remove it and record the outcome.
5. Make every pass idempotent. Missing objects, already-cleared journal rows and concurrent collector invocations must be safe.
6. Keep a dry-run mode that reports candidate count, bytes and planned removals without changing data.
7. Apply bounded batch size, elapsed-time and disk-scan limits. Emit structured counts and failures; never log filenames from untrusted metadata.

The grace period protects against ordinary request/transaction timing and backup/restore workflows; it is not a substitute for a race-free writer protocol.

### 3. Close the writer/collector race before enabling deletion

A second upload can publish an object while the collector is between its final reference query and filesystem unlink. A simple final SQL check is therefore insufficient.

A per-object MariaDB lifecycle lock is now implemented for publishers. Before enabling destructive collection, the future collector must use the exact same lock. It must coordinate every API process using the same asset root and the same authoritative MariaDB reference set. The protocol is:

- Publisher: acquire digest lock, publish or verify the object, commit metadata row, then release lock.
- Collector: acquire the same digest lock, re-check live references in MariaDB, remove only when no reference exists, then release lock.
- Lock acquisition must be bounded and crash-safe; stale locks must not permanently block an object.
- The lock implementation must be compatible with Windows and Docker Desktop shared storage. Do not assume POSIX advisory-lock semantics.
- If a reliable cross-process lock cannot be established for the selected filesystem, do not enable deletion on that filesystem. Keep dry-run diagnostics and surface an explicit unsupported-storage warning.

The lock does not make a MariaDB transaction and filesystem operation atomic. It serializes every writer and collector that honors this protocol, while the grace period and repeated reference check provide recovery from crashes.

### 4. Make cleanup auditable and conservative

- Never recursively delete the asset root or staging root.
- Never delete staging files unless they are older than a separate staging TTL and are not associated with an active upload. Use a distinct policy from published-object GC.
- Keep deletion results and failures in structured logs and a durable audit record.
- Keep a configurable maximum object count and byte budget per run.
- Make the first production default dry-run only. Require explicit configuration to enable destructive deletion.
- Provide a restore/reconciliation command that can report metadata rows with missing objects and objects without metadata references.
- Do not automatically recreate or silently discard metadata rows when discrepancies are found.

### 5. Verify Windows and Docker volume durability

Run a manual, documented matrix on the target Windows machine:

| Scenario | Expected observation |
|---|---|
| Local NTFS directory | Stream, sync, hard-link publish, verify and read succeed; no partial final object |
| Docker Desktop bind mount | Same behavior across container restart and Windows host restart |
| Docker named volume | Same behavior across container restart; volume persists when the container is recreated |
| Duplicate concurrent uploads | One valid object; all committed metadata references resolve to it |
| API termination during staging | Only a stale `.part` file remains; no published partial object |
| API termination after publish but before metadata commit | Reconciliation finds an unreferenced object; GC only removes it after grace and lock re-check |
| MariaDB unavailable during collector | Collector fails closed and deletes nothing |
| Two collector processes | No duplicate/racing destructive operations |
| File tampering or missing object | Verification/reconciliation reports the mismatch without destructive repair |

Capture OS, Node, Docker Desktop, filesystem and volume type, test commands, results and any limitations. Do not mark this acceptance complete from hosted CI alone.

## Consequences

- The initial storage contract remains compatible; a future maintenance interface can be added without changing API asset DTOs.
- A future collector can use the implemented per-object MariaDB lock, but must still re-check references inside the lock and honor a grace period before unlinking.
- Every process sharing an asset root must use the same MariaDB server and database/schema. Sharing one asset root across different MariaDB schemas is unsupported because a collector could otherwise miss references held in another schema.
- MariaDB remains the authority for reference liveness; no fragile reference counter is introduced.
- The grace period, dry run, conservative defaults and audit trail reduce accidental data loss.
- Windows/Docker durability remains an explicit manual acceptance gate.
- If the storage backend cannot provide the required locking semantics, destructive GC stays disabled for that backend.

## Implementation sequence

1. [x] Add bounded, read-only reconciliation reporting; this is diagnostic only and does not delete files.
2. [x] Add a cross-process per-digest MariaDB lock and require publishers to hold it through object publication and metadata insert. CI verifies contention with two independent database pools; Windows/Docker host-volume acceptance is still pending.
3. [x] Add a durable MariaDB first-seen/last-seen candidate journal and lock-coordinated, read-only grace-period preview. This is not a collector and cannot unlink objects.
4. Add a destructive collector only after failure injection, cross-writer audit and Windows/Docker validation; require a fresh reference check under the same lock and explicit opt-in.
5. Add failure injection tests for publisher/collector races and process termination.
6. Execute the Windows/Docker durability matrix.
7. Enable destructive collection only after the above evidence is recorded.

## Current implementation: reconciliation, serialized publishing and dry-run candidate review

The implemented lifecycle foundation changes neither the asset metadata schema nor the published object layout:

- `LocalAssetStore.listObjects()` enumerates only the existing SHA-256 object layout, ignores non-conforming entries and symlink entries, and applies both object-count and filesystem-entry bounds.
- `LocalAssetStore.getObjectInfo()` checks path format and rejects symlink/non-regular parent or object entries before reporting file size.
- `reconcileAssetStore()` compares a bounded distinct set of MariaDB storage-key references with the local object listing. It classifies unreferenced object candidates, missing referenced objects and invalid referenced keys.
- `npm run assets:reconcile --workspace @pie/api -- --limit=1000` prints a JSON report. Exit code 2 signals an incomplete bounded scan; exit code 1 signals an error.
- The report is a point-in-time diagnostic. Concurrent uploads/deletes can change classifications while it runs. An unreferenced candidate is not proof that deletion is safe. If the MariaDB reference scan hits its bound, the report suppresses orphan candidates entirely and sets `scanCoverage.referencesComplete` to `false`; it never treats an incomplete reference list as proof of orphanhood.
- Uploads now split into `stage`, `publish` and `discard`: the stream is hashed and synced in `.staging` before lock acquisition; the final object is published only after acquiring the per-object lock; the `assets` row insert or duplicate lookup runs on the same pinned MariaDB connection before the lock is released. The staging file is discarded in a `finally` path.
- `withAssetObjectLock()` uses MariaDB `GET_LOCK()` / `RELEASE_LOCK()` and `db.connection().execute()` so acquisition, protected database operations and release share one session. MariaDB documents that named locks are server-wide and are released on connection termination ([GET_LOCK](https://mariadb.com/docs/server/reference/sql-functions/secondary-functions/miscellaneous-functions/get_lock), [RELEASE_LOCK](https://mariadb.com/docs/server/reference/sql-functions/secondary-functions/miscellaneous-functions/release_lock)).
- Lock acquisition defaults to a 10-second timeout and fails closed. Lock names are application-prefixed and bounded to MariaDB's 64-character identifier limit. All API processes sharing an asset root must connect to the same MariaDB server and use the same database/schema as the authoritative `assets` reference set. Sharing one root across independent database servers or schemas is unsupported.
- `asset_gc_candidates` is a durable MariaDB journal keyed by canonical `storage_key`, storing `first_seen_at`, `last_seen_at` and `byte_size`. The table deliberately has no foreign key to `assets`: an orphan has no live asset row by definition, and candidate history must survive the reference disappearing.
- `observeAssetGcCandidates()` performs a bounded inventory, then takes the same per-object lock as upload publishers, rechecks the object and live `assets` reference, and inserts/refreshes the journal row only for unreferenced objects. It clears candidate rows when an observed object is now referenced or disappears during the scan. It never modifies object files or `assets` rows.
- `previewAssetGcCandidates()` reads a bounded page from the journal and, under the same per-object lock, reloads the journal row, rechecks the object and live reference, then reports waiting or grace-period-eligible candidates. It does not modify the journal or filesystem. `plannedRemovals` is a preview count/byte total only.
- Run `npm run migrate --workspace @pie/api` to install migration `003_asset_gc_candidates` before using the new CLI. Run `npm run assets:gc --workspace @pie/api -- --mode observe` to seed/update the journal. The default CLI mode is `dry-run`: `npm run assets:gc --workspace @pie/api` previews after the configured seven-day grace period. `--mode observe` is the only CLI mode that mutates anything, and it writes only the candidate journal.
- There is intentionally no `--delete` option and no unlink path in this implementation. No staging cleanup, reference repair or automatic collection is implemented. A future collector must acquire the same per-object lock, re-query the MariaDB reference set while holding it and only then unlink after the configured grace period. Destructive cleanup remains disabled until crash/race tests and Windows/Docker Desktop durability validation pass.

## Acceptance criteria

- No asset object is removed while any MariaDB asset row references its storage key.
- The collector fails closed when MariaDB is unavailable or lock acquisition fails.
- Concurrent uploads and collectors cannot race into deleting a newly referenced object.
- Dry-run reports candidates without modifying objects or records.
- Repeated collection passes are idempotent.
- Windows and Docker Desktop behavior is documented from actual target-machine tests.
