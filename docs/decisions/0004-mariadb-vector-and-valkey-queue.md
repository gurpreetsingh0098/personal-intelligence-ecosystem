# ADR 0004: Reuse MariaDB native vectors and Valkey for the initial infrastructure

- **Status:** Accepted for the initial infrastructure; runtime proofs of concept pending
- **Date:** 2026-11-29
- **Decision owners:** Project owner

## Context

The starter repository initially configured MariaDB 11.4, a generic Redis 7 image and Qdrant. No application database schema, migration, production queue consumer or vector retrieval code has been implemented. This is the lowest-cost point to simplify the stack based on existing open-source capabilities.

The application is local-first and begins as a single-user system. Operating three separate stateful infrastructure services for relational data, vector search and background jobs is not justified before a representative benchmark shows a need.

## Decision

1. **Use MariaDB Community 11.8.10 LTS as the relational source of truth and initial vector-search engine.** MariaDB Community 11.8 includes native vector search. Use fixed-dimension vector columns and one vector index per embedding table.
2. **Do not deploy Qdrant in the first-release Compose stack.** Reconsider it only if benchmarks, filtering requirements, multiple embedding spaces or independent scaling needs demonstrate a material advantage.
3. **Use Valkey 8.1.12 instead of the generic Redis image.** Valkey is Redis-protocol-compatible and distributed under BSD-3-Clause. Pin the patch release in the Compose template.
4. **Evaluate BullMQ 6.7.10 as the first queue-library candidate.** It is MIT-licensed and its documentation describes Valkey as compatible. Its separate compatibility guidance cautions that not all Redis-compatible services are regularly tested. Do not production-approve the combination until the committed BullMQ/Valkey POC passes.
5. **Keep durable job state and business state in MariaDB.** Valkey/BullMQ is a coordination layer only. Delivery can be at least once; every handler must be idempotent and recoverable.
6. **Preserve provider boundaries.** Application code depends on a first-party JobQueue interface, not BullMQ classes; embedding access depends on a VectorSearch interface, not direct SQL calls in domain logic.

## Consequences

### Benefits

- Removes one mandatory database service from local setup.
- Keeps initial relational and vector data in one durable database.
- Uses a BSD-3-Clause Valkey image instead of a floating Redis tag.
- Allows a future queue-library change without rewriting application business logic.
- Keeps original media outside both the relational database and queue payloads.

### Constraints and risks

- MariaDB vector indexes are dimension-specific and only one vector index is allowed per table. Different embedding dimensions or model spaces need separate embedding tables or a future vector-store change.
- MariaDB's vector optimizer expects a compatible vector-distance ORDER BY with LIMIT. Query patterns must be tested with EXPLAIN and realistic filters.
- Qdrant may be better if the product later requires many vector collections, independent scaling, rich payload filtering or specialized vector workloads.
- BullMQ/Valkey compatibility must be measured rather than assumed from Redis protocol similarity.
- BullMQ can deliver at least once. Durable idempotency keys, attempt tracking and a reconciliation mechanism are still required.
- Pinning images means maintenance upgrades must be deliberate and tested.

## Proof-of-concept implementation

The isolated harness lives in `poc/infrastructure/`:

- `mariadb_vector_poc.py`: 4,096 deterministic 768-dimensional vectors, cosine index creation, EXPLAIN index selection, nearest-neighbour verification and query timing.
- `queue/valkey-bullmq.mjs`: duplicate job IDs, retry/backoff, concurrency, worker restart recovery and AOF persistence across an actual Valkey container restart.
- `.github/workflows/infrastructure-poc.yml`: repeatable MariaDB 11.8.10 vector validation and BullMQ/Valkey 8.1.12 queue/AOF restart tests.

Both CI jobs passed on 2026-11-29 (workflow run: https://github.com/gurpreetsingh0098/personal-intelligence-ecosystem/actions/runs/46289342095). The queue job restarted an AOF-enabled Valkey container while a job was waiting, then verified the job remained available and was processed by a new worker.

These tests validate the selected versions and bounded scenarios on GitHub-hosted Linux runners. They do not replace Windows Docker Desktop verification, representative vector corpus benchmarks, or application-level job idempotency/reconciliation tests. The candidate components are approved for the initial prototype; production use remains conditional on the outstanding validation.

## Alternatives considered

### Keep MariaDB 11.4 + Qdrant + Redis

Rejected for the initial stack because it preserves unnecessary service count and a mutable Redis image even though MariaDB 11.8 has native vectors.

### PostgreSQL + pgvector + BullMQ

Viable alternative. pgvector is mature, and BullMQ also supports PostgreSQL. However, the repository already selected MariaDB and the user's local development context uses MariaDB. Changing the primary database now would add migration and familiarity costs without a demonstrated benefit. Revisit only if the MariaDB vector or SQL POC is materially weaker.

### MariaDB + Qdrant + Valkey

Deferred. Keep Qdrant as a fallback rather than operating it before the product has a representative vector workload.

### PostgreSQL-backed queue libraries

pg-boss and Graphile Worker are viable PostgreSQL-native options but require a second database platform if MariaDB remains the application store. They are not selected for the current stack.

## Validation still required before production use

- Run the local Docker Compose smoke test on the user's Windows machine, including `npm run test:local-aof`.
- Benchmark MariaDB using vectors generated by the selected embedding model, realistic metadata filters and a representative library size on the target PC.
- Add application-level integration tests for handler idempotency, cancellation, durable state reconciliation and recovery after worker/process interruption.
- Keep Qdrant deferred until representative retrieval measurements show MariaDB is insufficient.

## References

- MariaDB 11.8 maintenance release: https://mariadb.com/resources/blog/mariadb-community-server-q4-2026-maintenance-releases/
- MariaDB vector table/index syntax: https://mariadb.com/docs/server/reference/sql-structure/vectors/create-table-with-vectors
- MariaDB vector query/index guidance: https://mariadb.org/projects/mariadb-vector/
- Valkey 8.1.12 release and Docker tags: https://valkey.io/download/releases/v8-1-12/
- Valkey source and BSD-3-Clause licence: https://github.com/valkey-io/valkey
- BullMQ 6.7.10: https://www.npmjs.com/package/bullmq
- BullMQ Valkey compatibility note: https://docs.bullmq.io/quick-start
- BullMQ compatibility guidance: https://docs.bullmq.io/guide/redis-tm-compatibility
