# ADR 0004: Reuse MariaDB native vectors and Valkey for the initial infrastructure

- **Status:** Accepted for the initial infrastructure; queue-library POC remains pending
- **Date:** 2026-11-29
- **Decision owners:** Project owner

## Context

The starter repository initially configured MariaDB 11.4, a generic Redis 7 image and Qdrant. At this point, no database schema, migrations, queue consumer or production vector code has been implemented. This is the lowest-cost point to simplify the stack based on existing open-source capabilities.

The application is local-first and begins as a single-user system. Its first workload is expected to combine relational content metadata, source/asset provenance, background processing and semantic retrieval. Operating three separate stateful infrastructure services for those responsibilities is not justified before a benchmark shows a need.

## Decision

1. **Use MariaDB Community 11.8.10 LTS as the relational source of truth and initial vector-search engine.** MariaDB Community 11.8 makes native vector search generally available in an LTS release. Use fixed-dimension vector columns and one vector index per embedding table.
2. **Do not deploy Qdrant in the first-release Compose stack.** Reconsider it only if benchmarks, filtering requirements, multiple embedding spaces or independent scaling needs demonstrate a material advantage.
3. **Use Valkey 8.1.12 instead of the generic Redis image.** Valkey is Redis-protocol-compatible and distributed under BSD-3-Clause. Pin the patch release in the Compose template.
4. **Use BullMQ as the preferred queue-library proof-of-concept.** BullMQ is MIT-licensed and documents Valkey support plus TypeScript and Python SDKs. Do not add the dependency until the POC verifies worker operation, graceful shutdown, retries, cancellation and restart behaviour on our Windows/Docker setup.
5. **Keep durable job state and business state in MariaDB.** Valkey/BullMQ is a coordination layer only. Because BullMQ provides at-least-once delivery, every handler must be idempotent and recoverable.
6. **Preserve provider boundaries.** Application code depends on a first-party JobQueue interface, not BullMQ classes; embedding access depends on a VectorSearch interface, not direct SQL calls in domain logic.

## Consequences

### Benefits

- Removes one mandatory database service from local setup.
- Keeps initial relational and vector data in one durable database.
- Uses an explicit BSD-3-Clause Valkey image instead of an ambiguous floating Redis tag.
- Allows a future queue-library change without rewriting application business logic.
- Keeps original media outside both the relational database and queue payloads.

### Constraints and risks

- MariaDB vector indexes are dimension-specific and only one vector index is allowed per table. Different embedding dimensions or model spaces need separate embedding tables or a future vector-store change.
- MariaDB's vector optimizer expects a compatible vector-distance ORDER BY with LIMIT. Query patterns must be tested with EXPLAIN and realistic filters.
- Qdrant may be better if the product later requires many vector collections, independent scaling, rich payload filtering or specialized vector workloads.
- BullMQ has at-least-once delivery. Durable idempotency keys, attempt tracking and a reconciliation mechanism are still required.
- Pinning images means maintenance upgrades must be deliberate and tested.

## Alternatives considered

### Keep MariaDB 11.4 + Qdrant + Redis

Rejected for the initial stack because it preserves unnecessary service count and a mutable Redis image even though MariaDB 11.8 has native vectors.

### PostgreSQL + pgvector + BullMQ

Viable alternative. pgvector is mature, and BullMQ also documents a PostgreSQL backend. However, the repository already selected MariaDB and the project owner has a MariaDB-based local development context. Changing the primary database now would add migration and familiarity costs without a demonstrated benefit. Revisit only if a proof of concept shows MariaDB's vector or query limitations are material.

### MariaDB + Qdrant + Valkey

Deferred. Keep Qdrant as a fallback rather than operating it before the product has a representative vector workload.

### PostgreSQL-backed queue libraries

pg-boss and Graphile Worker are viable PostgreSQL-native options but require a second database platform if MariaDB remains the application store. They are not selected for the current stack.

## Validation required before implementation

- Verify MariaDB 11.8 vector creation, insertion, cosine search and index use using EXPLAIN on representative dimensions.
- Test queue add, retry/backoff, cancellation, concurrency, graceful shutdown, restart/recovery, event delivery and idempotency with BullMQ + Valkey.
- Benchmark with representative content sizes and expected local hardware.
- Keep the Qdrant decision open until the first retrieval corpus is measured.

## References

- MariaDB 11.8 vector overview: https://mariadb.com/docs/server/reference/sql-structure/vectors/vector-overview
- MariaDB 11.8 release notes: https://mariadb.com/docs/release-notes/community-server/11.8/what-is-mariadb-118
- Valkey source and BSD-3-Clause licence: https://github.com/valkey-io/valkey
- Valkey 8.1.12: https://valkey.io/download/releases/v8-1-12/
- BullMQ documentation: https://docs.bullmq.io/
