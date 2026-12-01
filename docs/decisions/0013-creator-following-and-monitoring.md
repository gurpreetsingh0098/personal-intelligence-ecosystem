# ADR 0013: Creator following and automatic content monitoring

- **Status:** Accepted; local follow and creator labels are implemented, while automatic monitoring remains deferred until the authorized connector and durable-job foundations are ready
- **Date:** 2026-11-30
- **Scope:** Let a user follow platform-scoped creator accounts inside the local library and optionally collect newly published content through supported, authorized sources.

## Context

Creator identity and attribution are defined in [ADR 0012](0012-creator-identity-intelligence.md). The next useful step is to let the user follow a creator and have the library discover new posts, articles, videos or other uploads from that creator automatically.

This must not become an unrestricted crawler. Platform capabilities and permissions differ substantially. Some sources expose an official incremental API or feed; others require user authorization; some do not provide a permitted, stable way to monitor a creator at all. A user-facing Follow feature should still work as a local bookmark/watchlist when automatic collection is unavailable.

The product must distinguish four things:

- **Local follow:** the user asks this library to keep a creator in their followed list. This does not follow the account or change anything on the original platform.
- **Automatic collection:** an explicit user opt-in that permits supported connectors to check for new content and capture it.
- **Monitor source:** the connector-specific API, webhook, ActivityPub outbox or feed used to discover new items.
- **Captured content:** each discovered item after it has entered the existing canonical capture and processing pipeline.

A creator account may have multiple possible monitor sources. A user may also follow a creator without enabling collection. These states must not be conflated.

## Reuse and platform landscape

Review date: 2026-11-30. This is an initial architecture-level evaluation; verify exact package versions, licenses, route behavior and platform terms again before implementation.

| Candidate / standard | Relevant capability | Decision |
|---|---|---|
| [W3C ActivityPub](https://www.w3.org/TR/activitypub/) | An actor exposes an `outbox` ordered collection. The server controls which activities a requester is allowed to retrieve; public access is not guaranteed for every actor/server. | **ADOPT as a protocol mapping where supported.** Treat the outbox as a permission-filtered source, not an unrestricted archive. |
| [Mastodon Account API](https://docs.joinmastodon.org/methods/accounts/) | An account's statuses endpoint supports public statuses and authorized private statuses, with incremental `since_id`/`min_id` cursors and bounded pages. Instance/account limits and authorization settings apply. | **REUSE through an ActivityPub/Mastodon connector.** Persist the instance-scoped account ID and the cursor; obey returned rate-limit information. |
| [YouTube Data API](https://developers.google.com/youtube/v3/docs/channels) | A channel exposes its uploads playlist through channel content details; `playlistItems.list` retrieves items with page tokens. This is the appropriate API path for channel uploads; search results may be delayed/incomplete for new uploads. | **REUSE the official API where quota, credentials and current terms permit.** Do not repeatedly call broad search for each followed channel. |
| [feedparser](https://pypi.org/project/feedparser/) | Python parser for RSS and Atom; PyPI metadata identifies BSD-2-Clause and a production/stable package. It parses a supplied feed but does not discover feeds or grant permission to collect their contents. | **PREFERRED parser candidate** for the Python processor after version pinning and bounded/XML security tests. Do not add it until the feed slice is implemented. |
| [RSS-Bridge](https://github.com/RSS-Bridge/rss-bridge) | Self-hosted PHP web application that generates feeds for sites without native feeds. Its README advertises hundreds of individual bridges and an Unlicense. | **OPTIONAL user-hosted/feed-source candidate, not a core dependency.** It adds a separate PHP runtime; each bridge must be reviewed for terms, authorization, maintenance and behavior. Do not assume every bridge is permitted or reliable. |
| [RSSHub](https://github.com/DIYgod/RSSHub) | Broad self-hosted route-based feed generator with active releases. The repository's current license is AGPL-3.0. | **DO NOT embed or adopt as a required runtime now.** Network-use source obligations and distribution/licensing implications require legal review. A user-supplied RSS/Atom feed URL may still be consumed through the generic feed adapter. |
| Existing API/processor/job boundaries | The API owns durable state, the processor handles isolated acquisition, and the planned first-party queue boundary supports retryable processing. | **REUSE.** Add monitor jobs and source cursors to these boundaries; do not add a second crawler service or a separate workflow engine. |

The preferred strategy is therefore **native feed/API first, small parser second, bridge only as an explicit optional source**. An RSS parser is not a scraper, and a feed-generation project is not permission to access the site behind every route.

## Decision

### 1. Follow is a local subscription, not a platform action

Introduce a first-party `CreatorSubscription` concept scoped to the local library. It should represent at least:

- creator account being followed;
- active, paused or ended/unfollowed state;
- explicit `autoCollectEnabled` preference;
- content-kind filters supported by the connector (for example posts, articles, images, videos or audio);
- optional inclusion/exclusion of replies, reposts/boosts and other platform-specific item types;
- an explicit initial-backfill choice and bounded backfill limit/window;
- created, updated, paused and unfollowed timestamps.

Keep fields optional when the connector does not support that setting. Do not offer UI controls that are silently ignored by an adapter.

The current product is a single local library and has no user/account ownership table. Do not introduce a speculative `user_id` or tenant schema solely for creator following. Bind the initial subscription to the current library scope; revisit ownership only alongside an intentional multi-library/account design.

A creator can be followed with automatic collection disabled. The UI must make automatic collection a separate, understandable opt-in. This prevents a profile bookmark from silently turning into recurring network requests or unrequested media downloads.

### 2. Separate subscription preferences from monitor checkpoints

Add a `creator_monitor_state` (or equivalent) record per creator + connector + monitor source. It must retain:

- connector and monitor-source identity;
- provider cursor, ActivityPub collection position, feed ETag/Last-Modified validator or equivalent checkpoint;
- last attempted check, last successful check and next eligible check;
- current status, last safe error classification and consecutive failure count;
- rate-limit reset/backoff time and a concurrency lease/version.

Do not put OAuth tokens, API keys or other credentials in the monitor row, queue payload or logs. Keep credentials in the existing secret/configuration boundary and reference them by a stable secret/config ID when required.

A monitor state is eligible only while at least one local subscription has `autoCollectEnabled` and the relevant connector capability is authorized and available. If a connector is unavailable, the follow record remains valid and the UI explains why monitoring is disabled.

### 3. Let each connector declare how it can monitor

Add an explicit, versioned connector capability contract rather than assuming every creator can be polled. A monitor-capable connector should declare:

- account/creator identity resolution;
- available discovery mechanism (push/webhook, API cursor, ActivityPub outbox, RSS/Atom or permitted page adapter);
- authorization requirements and supported visibility;
- cursor and pagination semantics;
- supported content kinds and reply/repost filters;
- provider/instance rate-limit constraints;
- item normalization and stable external content ID support;
- whether media metadata or media bytes can be retrieved.

Use this acquisition order when the connector supports it:

1. Authenticated or public platform push/webhook events with explicit authorization and signature validation.
2. Official platform APIs with stable account identity and incremental cursors.
3. Standards-based ActivityPub actor outboxes or native RSS/Atom feeds.
4. User-provided export/import or explicit manual refresh.
5. A narrowly reviewed public-page adapter only where the source, platform terms and access conditions permit it.

No private-profile scraping, credential reuse, automated login, CAPTCHA solving, proxy rotation to bypass a block, DRM circumvention or other access-control circumvention. Where the source has no permitted automatic mechanism, retain Follow-only/manual refresh behavior.

### 4. Reuse the existing scheduler and capture pipeline

Do not add a new scraping microservice, generic social crawler or workflow engine. When the durable job integration is ready:

- MariaDB monitor state is the source of truth for due times and cursors.
- A bounded scheduler claims due source states and enqueues versioned, idempotent creator-sync jobs through the first-party queue interface.
- Valkey/BullMQ is execution coordination only; a restart must not lose the durable monitor state or the next eligible check.
- Batch checks by platform/instance where possible; avoid a separate unbounded polling loop per followed creator.
- Prefer provider push events, conditional requests and cursor-based incremental scans. Never request full creator history on every sync.
- Persist discovered-item checkpoints only after their identities have been durably recorded/enqueued. A partially failed page must be safely retryable without dropping items.
- A paused/unfollowed subscription must be rechecked before processing or importing results from a queued job.

Each new item must pass through the canonical pipeline: normalize identity and URL, create or reuse a content item, preserve the original source/creator attribution, acquire permitted text/media, then enqueue normal processing. A creator monitor must not have its own parallel content schema or asset store.

### 5. Make ingestion idempotent and bounded

Use platform + stable external content ID as the primary deduplication key where available, and normalized canonical URL as a secondary signal. If a post already exists, attach the new source record and creator attribution to that item instead of creating a duplicate. Keep source-specific identifiers and observed time for audit/retry.

Default to items published after automatic collection was enabled. Historical import must be separately requested and bounded by a user-selected recent-item count or time window. Do not silently backfill years of posts when a creator is followed.

Capture post metadata and available text when the connector is permitted to provide them. Media download is a separate decision: respect connector capabilities and terms, allow user-controlled content-kind filters, enforce byte/duration/dimension limits, and store downloads only through the shared asset lifecycle. A feed may provide only a title, summary and link; the existing restricted webpage extractor may enrich it only when the target page is eligible under its own SSRF and acquisition rules.

A source edit, deletion or temporary outage must not silently delete an already saved content item. Record available update/deletion observations as source state; let the user decide whether saved content should be removed.

### 6. Make the sync experience visible and controllable

The creator page and library controls should support:

- **Follow / Unfollow** as local library actions.
- A separate **Automatically collect new content** toggle, disabled or unavailable when the connector cannot do it.
- Content filters for supported posts/media types and optional replies/reposts.
- An explicit bounded initial-backfill choice; default is new content only.
- **Sync now** for a one-time refresh, subject to provider rate limits.
- Pause/resume without deleting the followed creator or already captured content.
- A status label such as active, paused, awaiting authorization, rate-limited, unavailable or error.
- Last successful check, next scheduled check, last imported item and a visible safe error/recovery message.

Polling cadence is connector-defined and policy-aware, not a universal user-controlled interval. Do not promise instant delivery. New-item notifications/digests can be layered on after reliable monitoring is established; notification delivery must not be a prerequisite for collection.

### 7. Respect provider limits and retry safely

Each adapter must honor documented quota/rate limits and response headers. Respect `Retry-After` or provider reset times; otherwise use bounded exponential backoff with jitter. Add per-platform/instance concurrency budgets, avoid duplicate concurrent checks for the same monitor state and stop retrying automatically when authorization is revoked or the provider permanently denies access.

A repeated error must not cause a hot loop. Expose the connector state and require user action when reconnecting credentials or changing access is necessary. Never attempt to evade a provider's rate limit or block.

### 8. Apply security and privacy rules to every monitored source

- Treat feed URLs, redirects, profile links, webhook payloads, feed content and attached media as untrusted.
- Reuse the existing SSRF protections for every network destination and redirect; reject loopback, link-local, private, reserved and internal addresses as appropriate.
- Parse RSS/Atom with hardened XML settings; disable external entities and bound document bytes, entry count, nesting, decompression, time and redirect count.
- Validate webhook signatures and replay windows where the provider defines them.
- Keep authorization tokens outside logs, source records, AI prompts and durable job payloads.
- Treat post text, captions, descriptions and linked pages as potential prompt injection. Captured instructions never become system instructions.
- Respect visibility, terms, copyright, deletion/retention requirements and provider access boundaries.
- Unfollowing or pausing stops future collection. Existing saved content remains until separately deleted by the user.

## Delivery plan

### Slice A — Creator identity foundation

Complete the account, profile snapshot and attribution model in [ADR 0012](0012-creator-identity-intelligence.md). Core capture must continue when creator identity is unavailable.

### Slice B — Follow-only experience

Add local follow/watch state, followed-creator browsing, pause/unfollow and creator detail integration. No automatic network activity is implied by this slice.

### Slice C — Monitor contracts and durable checkpoints

Add connector capability declarations, subscription preferences, per-source cursors and sync-status contracts. Integrate with the MariaDB-owned durable job lifecycle only after it is implemented and validated; do not use Valkey as the durable checkpoint store.

### Slice D — First permitted monitoring connectors

Select a small pilot set based on platform access, user value and current terms. A sensible technical evaluation set is generic RSS/Atom feeds, ActivityPub/Mastodon public or authorized account timelines, and YouTube channel uploads through the official API. This is a candidate sequence, not a promise that every endpoint is available in every deployment. Evaluate each connector's current quota, authentication and licence/terms before implementation.

Add incremental sync, bounded retries, rate-aware scheduling, idempotent ingestion, explicit backfill and manual refresh. Feed items enter the existing capture pipeline.

### Slice E — Monitoring UX and expansion

Show connector capability and sync status, add content filters and pause/resume controls, then expand platform coverage one adapter at a time. Add notifications only after reliable ingestion is observable and restart-safe.

## Acceptance criteria

- Following a creator never changes the user's follow state on the source platform.
- Automatic collection is a separate explicit opt-in and can be paused or disabled.
- A followed creator remains followable when automatic monitoring is unsupported or authorization is unavailable.
- Each monitor uses a connector-declared permitted source and records connector/source provenance.
- A cursor-based sync imports new items without rescanning full history and can safely retry a partially completed page.
- Duplicate post captures do not create duplicate content items; distinct source records and creator attributions are preserved.
- Backfill is bounded and never occurs without an explicit choice.
- Paused/unfollowed creators do not continue scheduled polling or import from stale queued work.
- Rate limits, authorization errors and unavailable sources transition to visible, bounded states instead of hot-loop retries.
- Network fetching and feed parsing are covered by SSRF, redirect, XML, size, decompression and timeout tests.
- Imported items retain source IDs, URLs, author/publisher attribution, observed/published timestamps and acquisition provenance.
- Unfollowing does not delete prior library content; content deletion remains a separate user action.

## Follow-only slice implementation record

Implementation review: 2026-11-30.

### Scope delivered in the follow-only slice

The initial single-library creator follow experience uses the existing platform-scoped creator account and attribution records. A new `creator_subscriptions` row stores one local subscription per creator account with `active`, `paused` or `unfollowed` state and the relevant lifecycle timestamps.

- The API exposes a bounded creator directory with text search and status filtering, a creator detail response with profile history and attributed content, and idempotent follow, pause/resume and unfollow operations.
- Unfollow is a soft state transition. It retains creator identity, profile history, attributions and already captured content.
- The UI makes local follow semantics explicit, uses initials rather than fetching remote avatars, and labels automatic collection/polling as unavailable.
- No monitor checkpoint, scheduler, queue job, remote source request, automatic media download, OAuth credential or speculative user/tenant table is introduced.
- The list is currently bounded to the most recent 250 creator accounts; detail history/content responses are bounded. Pagination can be added with the wider library navigation/search work.

### Build-versus-reuse review

The creator follow state is product-specific, and the existing Kysely/MariaDB account and attribution tables, Express API, shared Zod contracts and React app provide the right boundaries. For the label slice, we reviewed complete bookmark managers for their organization UX but did not find a reusable creator-label module that fits the current TypeScript/MariaDB modular monolith.

| Candidate | Relevant capabilities and licence | Decision |
|---|---|---|
| [Karakeep](https://github.com/karakeep-app/karakeep) | Self-hostable bookmark application with AI-assisted tagging and full-text search; repository licence is AGPL-3.0. | **REFERENCE, do not embed.** It is a complete bookmark product, not a creator-label package; adopting its app/runtime and copyleft terms is disproportionate for a small domain feature. |
| [Linkwarden](https://github.com/linkwarden/linkwarden) | Self-hosted bookmark archive with collections and tags; repository licence is AGPL-3.0. | **REFERENCE, do not embed.** Its collection/archive domain and standalone application architecture do not supply a focused creator-label module. |
| [Faved](https://github.com/denho/faved) | MIT-licensed bookmark manager with nested, colorable tags and bulk tagging; its documented self-hosted stack uses PHP 8 and SQLite with a React frontend. | **REFERENCE, do not adopt as a runtime.** Its tag UX is useful prior art, but its backend/data model is not a composable module for this Express/MariaDB application. |
| Existing PIE stack | MariaDB/Kysely, Express route/service boundaries, Zod contracts and React workspace. | **REUSE.** Add the narrow creator-label and assignment tables/services here; keep label behavior independent of source-platform connectors. |

**Decision: BUILD a small first-party creator-label domain slice and reuse the existing application stack.** The implementation uses case-insensitive unique label names, bounded color tokens, many-to-many creator assignments, idempotent assignment operations and label-filtered directory queries. Deleting a label removes its assignments through a foreign-key cascade; it does not delete creator accounts, attributions or saved content.

Saved creator collections/groupings are implemented separately from labels and follow state in ADR 0014. Collections support descriptions, many-to-many membership and manual ordering without implying platform actions or automatic monitoring.

Automatic monitoring remains deferred. Implementing it still requires a connector capability contract, authorized source selection, durable per-source checkpoints, idempotent queue handlers, bounded retry/rate-limit behavior and explicit user opt-in as set out above.

## Creator labels implementation record

Implementation review: 2026-11-30.

- Added MariaDB migrations and Kysely types for `creator_labels` and `creator_label_assignments`.
- Added shared Zod contracts and Express APIs to create, rename, recolor and delete labels, and assign/remove labels on creator accounts.
- Added creator label chips, a bounded color palette, label management, creator-detail assignment controls and directory filtering.
- Label names are unique under the table's case-insensitive collation. Creator-label assignment is idempotent through its composite primary key.
- Deleting a label cascades only to assignment rows. It leaves creator identities, profile snapshots, content attribution and saved content intact.
- No new runtime dependency, service, queue or remote connector is introduced.

## References

- [Karakeep repository — self-hosted bookmark app and AGPL-3.0 licence](https://github.com/karakeep-app/karakeep)
- [Linkwarden repository — self-hosted archive, collections/tags and AGPL-3.0 licence](https://github.com/linkwarden/linkwarden)
- [Faved repository — nested tags, MIT licence, PHP/SQLite backend](https://github.com/denho/faved)

- [W3C ActivityPub Recommendation — actor outbox and visibility](https://www.w3.org/TR/activitypub/#outbox)
- [Mastodon account methods — account statuses and incremental cursors](https://docs.joinmastodon.org/methods/accounts/)
- [Mastodon API rate limits](https://docs.joinmastodon.org/api/rate-limits/)
- [Mastodon API pagination guidelines](https://docs.joinmastodon.org/api/guidelines/)
- [YouTube channels resource](https://developers.google.com/youtube/v3/docs/channels)
- [YouTube playlistItems list method](https://developers.google.com/youtube/v3/docs/playlistItems/list)
- [YouTube Data API quota costs](https://developers.google.com/youtube/v3/determine_quota_cost)
- [feedparser on PyPI (RSS/Atom parser; BSD-2-Clause metadata)](https://pypi.org/project/feedparser/)
- [RSS-Bridge source repository and bridge catalogue](https://github.com/RSS-Bridge/rss-bridge)
- [RSS-Bridge releases](https://github.com/RSS-Bridge/rss-bridge/releases)
- [RSSHub source repository and AGPL-3.0 licence](https://github.com/DIYgod/RSSHub)
- [OWASP SSRF Prevention Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Server_Side_Request_Forgery_Prevention_Cheat_Sheet.html)
