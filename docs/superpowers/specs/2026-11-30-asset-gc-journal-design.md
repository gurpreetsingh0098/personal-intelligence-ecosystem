# Asset orphan candidate journal and dry-run design

- Date: 2026-11-30
- Status: Implemented for non-destructive observation and preview; destructive collection remains proposed
- Scope: Track unreferenced content-addressed objects and report grace-period eligibility without unlinking files or changing asset references.

## Intent

Provide a durable, auditable first-seen clock for objects that appear unreferenced, then give operators a bounded dry-run preview after a configurable grace period. This closes the gap between a point-in-time reconciliation report and a future collector without prematurely enabling deletion.

MariaDB's `assets` table remains the only authoritative source of live references. The journal is a candidate/observation record, not a second liveness index.

## Reuse evaluation

Search date: 2026-11-30.

- [`@adhd/sox-blob-store` 0.2.11](https://www.npmjs.com/package/@adhd/sox-blob-store), MIT, provides a useful content-addressed storage and mark-and-sweep GC reference implementation, including grace periods and cross-process sweep coordination. Its `refs`, `blob_meta` and `gc_runs` tables are persisted through `@adhd/sox-store-adapter`; the documented adapter backends are SQLite or Turso rather than this application's existing MariaDB schema. Adopting its reference tables would create a second authority. A new MariaDB adapter would be a significant unproven integration, not a small wrapper. Decision: REJECT as a direct backend; reuse the lifecycle concepts only.
- [`cacache` 21.0.2](https://www.npmjs.com/package/cacache), ISC, is a mature content-addressed cache with integrity checking and garbage collection. Its own cache index defines cache entry liveness; it does not consume this application's MariaDB `assets` references. Decision: REJECT as the asset lifecycle backend.
- Use the existing Node filesystem/stream/crypto APIs, Kysely 0.29.9 and MariaDB 11.8.10. No new dependency or second metadata store is introduced.

## Data model

Migration `003_asset_gc_candidates` creates:

- `storage_key`: canonical SHA-256 storage key, primary key.
- `first_seen_at`: time the object was first observed without a live `assets` row.
- `last_seen_at`: most recent successful observation.
- `byte_size`: last verified filesystem byte size.

The table intentionally has no foreign key to `assets`: candidate rows describe the absence of a reference and must survive while the reference set is empty. The row is deleted when observation finds a live reference or the object disappears during an observation. The journal is stored in the same authoritative MariaDB database/schema as `assets`.

## Operations

### Observe mode

`observeAssetGcCandidates()`:

1. Enumerates the bounded local object inventory under the existing SHA-256 layout.
2. For each enumerated object, acquires the same per-object MariaDB named lock used by upload publishers.
3. Rechecks the object path/size and queries `assets.storage_key` while holding the lock.
4. If the object is missing or referenced, clears any existing candidate row.
5. If unreferenced, inserts a new candidate with `first_seen_at = last_seen_at = now`, or updates only `last_seen_at` and `byte_size` for an existing candidate. Existing `first_seen_at` is preserved.
6. Reports filesystem coverage, elapsed-time coverage, lock timeouts, ignored entries and classification counts.

Observe mode mutates only `asset_gc_candidates`. It never changes `assets` rows or filesystem objects.

### Dry-run mode

`previewAssetGcCandidates()`:

1. Reads at most `maxCandidates + 1` journal rows to detect truncation.
2. Acquires the same per-object lock for each candidate.
3. Reloads the journal row after lock acquisition, then rechecks object existence and the current `assets` reference set.
4. Reports candidates as waiting or eligible based on `first_seen_at + gracePeriodMs`.
5. Reports stale referenced/missing/invalid entries and lock timeouts without changing the journal.

The `plannedRemovals` field is a count and byte-size estimate, not an executed operation. Dry-run is the CLI default and does not update the journal, asset metadata or filesystem.

## Bounds and failure behavior

- Object/candidate limit: 1–10,000.
- Observation filesystem-entry budget: 20 times the object limit.
- Maximum operation duration: 1–600 seconds from the CLI.
- Per-object lock timeout: 0.1–10 seconds from the CLI; service default is 2 seconds.
- Grace period: 1–365 days from the CLI; CLI default is 7 days.
- Exit code 0: complete report; 2: incomplete due to scan/time/lock bounds; 1: operational or configuration failure.
- A lock timeout is reported as incomplete; it does not permit classification without the lock.
- Sharing an asset root requires the same MariaDB server and database/schema across all processes.

## Upload coordination

Inside the existing per-object publisher lock, upload now resets an existing candidate's first/last-seen timestamps before attempting metadata insertion. A successful insert or successful duplicate resolution clears the candidate row before releasing the lock. If publishing or metadata persistence fails after publication, the reset candidate remains, so a new grace period starts rather than inheriting an old timestamp.

## Non-goals and safety boundary

- No object unlink, file deletion or destructive collector.
- No `--delete` CLI option.
- No stale staging-file cleanup, TTL or process-local active-stage registry.
- No asset-row repair, resurrection or cascade changes.
- No claim that GitHub-hosted Linux CI validates Windows NTFS or Docker Desktop host-volume durability.
- No claim that the candidate journal is proof of deletability.

Any future collector must use this exact lock for its final reference recheck and unlink, revalidate the journal and object under lock, enforce a separate explicit opt-in and bounded byte/count budgets, and pass publisher/collector crash-race tests plus the target Windows/Docker matrix before deletion can be enabled.

## Acceptance

- First observation creates a durable first-seen timestamp.
- Subsequent observations preserve first-seen and refresh last-seen.
- Existing DB references cause candidate removal during observe.
- A successful upload/duplicate reference clears the candidate under the same lock.
- Dry-run reports waiting and grace-period-eligible candidates without modifying journal, metadata or files.
- Limits and lock timeout are reflected in completeness.
- The CLI rejects unknown/destructive options.
- No destructive filesystem operation exists in this implementation.
