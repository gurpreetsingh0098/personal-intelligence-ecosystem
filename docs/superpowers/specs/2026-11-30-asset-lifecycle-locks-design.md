# Asset lifecycle locking design

- Date: 2026-11-30
- Status: Implemented for the upload publisher; collector integration and target-filesystem acceptance remain open
- Scope: Serialize local object publication with future reference-aware collection; do not add deletion behavior in this change.

## Intent

Prevent the future collector from deleting a content-addressed object while an upload is publishing it and committing its MariaDB reference. All API instances that share an asset root must use the same MariaDB server and database/schema as the authoritative `assets` reference set. Use MariaDB named locks as the cross-process coordination authority rather than introducing filesystem-specific lock files.

## Approaches considered

1. **MariaDB named locks — choose this.** Use `GET_LOCK` / `RELEASE_LOCK` through a Kysely connection pinned for the entire critical section. It works across API processes that connect to the same MariaDB server, is independent of NTFS/Docker filesystem locking behavior, requires no extra dependency, and is automatically released when the session terminates. The database operation inside the lock must use the same pinned connection.
2. **`proper-lockfile` 4.1.2 (MIT) — reject for now.** It uses atomic directory creation and mtime-based stale detection and advertises local/network filesystem support. Its latest release was published about six years ago; it would add a new dependency and still require proving timestamp and directory-creation semantics on the actual Docker Desktop volume types.
3. **Native OS locks — reject.** A Windows/Linux split would add platform-specific implementation and testing, while Docker Desktop's host/guest filesystem boundary would remain to be validated.

## Design

- A storage key is converted to a stable MariaDB lock name with an application prefix and a truncated SHA-256 digest. The name is ASCII and no longer than 64 characters.
- Lock acquisition is bounded (10 seconds by default). A timeout or database error fails the upload/collector operation closed.
- Use `db.connection().execute(...)` to pin one Kysely connection. Acquire the lock, run the caller's database operations through the Kysely instance supplied to that callback, release the lock, and only then return the connection to the pool.
- Release is attempted in a `finally` path. If both the operation and release fail, preserve both errors. If the database session terminates, MariaDB releases its user lock with the session.
- Split storage writes into `stage`, `publish` and `discard`. Hash and sync the staged stream first without creating a published object. Then acquire the per-key lock, publish/verify the content-addressed object and insert its `assets` row while the same lock is held. Always discard the private staging file after the critical section.
- Duplicate uploads remain idempotent: after the lock is acquired, the hard-link publication either creates one object or verifies the already-published object; the existing unique asset index handles metadata duplicates.
- A future collector must use this exact lock helper around its final MariaDB reference re-check and object unlink. It must never infer that an object is safe to remove from the read-only reconciliation report alone.

## Goals

- Serialize writers and future collector operations for the same storage key across API processes using the same MariaDB server and database/schema.
- Keep the lock held until the metadata insert (or duplicate lookup) has completed.
- Ensure no published object is created before the writer has acquired the coordination lock.
- Fail closed on lock timeout or MariaDB failure.
- Keep the existing object layout and API DTOs unchanged.
- Add real MariaDB integration coverage using two independent connection pools.
- Keep destructive cleanup disabled until the future collector and Windows/Docker volume matrix are complete.

## Non-goals

- No garbage collection, object unlink, grace-period journal, staging TTL cleanup or repair.
- No reference-count column or second metadata database.
- No claim of Windows/Docker Desktop durability from GitHub-hosted Linux CI.
- No support for multiple independent MariaDB servers or database schemas sharing one asset root. Such a topology must be rejected or given a different reference/coordination authority.

## Acceptance

- Two independent pools cannot execute the critical section for the same storage key simultaneously.
- A lock timeout is observable and does not execute the protected callback.
- A callback failure still releases the lock so a second connection can acquire it.
- Upload publication is delayed until after lock acquisition, and metadata insertion happens before lock release.
- Staging files are removed on success and failure.
- Existing duplicate, upload-limit, integrity, download and read-only reconciliation tests remain green.
- Destructive collection remains disabled.
