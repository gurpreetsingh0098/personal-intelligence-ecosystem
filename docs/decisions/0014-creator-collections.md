# ADR 0014: Saved creator collections and manual membership ordering

- **Status:** Accepted and implemented
- **Date:** 2026-12-01
- **Scope:** User-managed, local-library collections that group creator accounts independently of labels and source-platform follow state.

## Context

The creator directory now supports platform-scoped creator identities, immutable profile observations, evidence-linked content attribution, local follow/pause/unfollow state and user-defined labels. Labels are useful for cross-cutting attributes such as topics or workflow states, but they do not provide a manually curated group with its own description and ordering.

A saved collection is a first-party organizational construct. It does not represent a playlist or group on the source platform, does not change platform follow state and does not trigger automatic collection or network activity.

## Open-source and reuse review

The creator identity/follow review in ADR 0013 already evaluated Karakeep, Linkwarden and Faved. Those are complete bookmark/archive applications, not focused creator-collection modules that fit this repository's Express, MariaDB/Kysely, shared-Zod-contract and React boundaries. Their collection/tag behavior is useful product prior art, but embedding an entire application or importing its persistence model would be disproportionate.

**Decision: reuse the existing PIE stack and build the narrow creator-collection domain slice.** No new runtime dependency, service, queue or external connector is needed.

## Decision

1. **Keep collections library-local.** Do not add speculative user, tenant or ownership columns; the application currently has one local library scope.
2. **Keep collections separate from labels.** A creator may have multiple labels and belong to multiple collections. Labels describe cross-cutting attributes; collections represent a deliberate grouping and can have a description and member order.
3. **Model collection membership as a many-to-many relation.** The collection table stores name/description and timestamps. The membership table stores the collection/creator pair, manual order and added time.
4. **Preserve creator and content data.** Removing a member removes only the membership. Deleting a collection cascades only to its membership rows; creator accounts, profile snapshots, attributions, labels and captured content remain unchanged. Deleting a creator account cascades its membership rows.
5. **Make membership and ordering idempotent and concurrency-safe.** The collection row is locked while adding or reordering members. Adding an existing member is a no-op. Reordering submits the complete current member ID list and is rejected with 409 if the set has changed; clients must reload rather than silently drop a concurrent addition.
6. **Bound the initial slice.** A collection may contain at most 250 creators, matching the current bounded creator directory. The UI disables manual reordering while other directory filters are active so it submits the complete collection order.
7. **Expose manual order in the creator directory.** Selecting a collection filters the directory to its members and sorts them by saved order. Accessible move-up/move-down controls update the complete ordering; no drag-only interaction is required.
8. **Do not infer platform behavior.** Collection membership never follows/unfollows a source account, polls a profile, enables automatic collection, downloads media or schedules a job.

## Data and API boundaries

- GET /api/creator-collections lists collection metadata and member counts.
- POST /api/creator-collections creates a collection.
- PATCH /api/creator-collections/:id edits its name/description.
- DELETE /api/creator-collections/:id deletes the collection and membership rows only.
- PUT and DELETE /api/creator-collections/:id/creators/:creatorId add/remove a creator.
- PATCH /api/creator-collections/:id/order accepts a complete, unique creatorIds list; missing, extra or duplicate members are rejected.
- GET /api/creators?collectionId=... returns collection members in saved order and can be combined with existing status, label and text filters.

All request/response data is validated with shared Zod contracts. No credentials or provider-specific state are introduced.

## Consequences and known limits

- Manual order is scoped to each collection; there is no global creator order.
- The initial UI uses accessible move-up/move-down controls. Drag-and-drop, nested collections, smart/dynamic collections, collection sharing and automatic membership rules remain out of scope.
- Collection membership is capped at 250 for the current bounded creator-directory experience. Pagination and larger collections can be introduced with the wider library navigation work.
- Deleting a collection removes only that collection's metadata and membership. It is not a bulk creator/content deletion mechanism.
