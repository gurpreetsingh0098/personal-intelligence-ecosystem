# ADR 0002: Local-first data ownership

- Status: Accepted
- Date: 2026-11-29

## Context

The application stores personally valuable research and original media. Cloud-only storage would create unnecessary dependency and privacy concerns.

## Decision

Keep original assets and the primary relational database under the user's control. Use cloud AI only as an optional provider with explicit data-egress settings. Treat vector indexes and caches as derived data.

## Consequences

- Local backups and disk-space management are first-class requirements.
- Cloud inference requires clear consent and provider metadata.
- The storage abstraction should allow a future self-hosted object store without changing the content model.
