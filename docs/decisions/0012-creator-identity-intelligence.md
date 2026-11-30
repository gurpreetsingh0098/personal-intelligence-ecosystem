# ADR 0012: Creator identity, profile history and content attribution

- **Status:** Accepted; creator identity foundation and structured article-author profile enrichment implemented
- **Date:** 2026-11-30
- **Scope:** Represent the people, organizations, publications and automated accounts that create or publish captured content, including platform-specific identity, public profile metadata, profile history and evidence-backed content attribution.

## Context

A large portion of the ecosystem's future library will be content published by identifiable authors, creators, channels, organizations or accounts. The current capture model records where a content item came from and, for some capture integrations, who sent it to the integration. It does not yet represent the author/publisher as a first-class identity.

These are different concepts:

- A **capture source** describes how and when this application received a content item. For example, a Telegram user may forward a YouTube link to the capture bot.
- A **content creator/account** describes the platform account or publisher responsible for the original post, video, article or other source content.
- A **profile snapshot** records what was publicly visible about that account at a particular observation time.
- A **content attribution** records the evidence-backed relationship between a content item and one or more creator accounts.

Do not overload `source_records.sender_label` with author information. It represents the sender/capture context, not the original creator. A single content item may have several creators, quoted accounts, republishers or capture sources.

Usernames, display names, bios/taglines, avatars and profile URLs are mutable. A handle can change, a profile can be edited or deleted, and avatar URLs can expire. Storing these as mutable columns on a content item would lose history and make identity resolution unreliable.

## Open-source and protocol landscape

Review date: 2026-11-30.

| Candidate / reference | Relevant capabilities | Decision |
|---|---|---|
| [W3C ActivityPub / ActivityStreams](https://www.w3.org/TR/activitypub/) | Defines interoperable actor concepts and properties such as actor ID, preferred username, display name, summary/bio, profile URL and icon. | **ADOPT as a mapping reference**, not as a mandatory runtime dependency. Platform adapters may map ActivityPub-compatible actors into the canonical creator contract. |
| [Mastodon Account API](https://docs.joinmastodon.org/entities/Account/) | Exposes an instance-scoped account ID, username/acct, display name, profile URL, bio/note, avatar and header URLs, account flags and profile fields. | **REUSE when a permitted Mastodon/ActivityPub adapter is built.** Preserve the instance/domain namespace; a username alone is not globally unique. |
| [YouTube Data API channel resource](https://developers.google.com/youtube/data/reference/rest/v3/channels) | Exposes a stable channel ID and structured channel title, description, custom URL, thumbnails, language and optional statistics/topic metadata. | **REUSE the official API where access, quota and terms permit.** Do not build a competing channel scraper for fields already provided by the API. |
| Existing platform connector APIs and permitted exports | Usually provide the most accurate platform-specific stable IDs and creator metadata. | **PREFERRED per connector.** Map into the shared contract and record adapter/version/provenance. |
| Generic social-profile scraping libraries / all-in-one integration frameworks | May cover selected platforms but cannot remove platform-specific access, permission, identity, rate-limit and data-shape differences. | **DO NOT ADOPT a generic dependency yet.** No reviewed universal library replaces the required first-party identity and attribution model. Evaluate narrowly when the initial platform set is selected. |
| Schema.org Article structured data / Google Article guidance | Defines `Article.author` as a `Person` or `Organization`; Google's guidance describes `author.url` as a URL that uniquely identifies the author. | **ADOPT as a source-metadata mapping reference.** Treat the URL as publisher-declared evidence, not verification; never fetch it as part of extraction. |
| Existing processor and acquisition adapters | Already provide bounded acquisition, isolation and a first-party integration boundary. | **REUSE.** Keep platform-specific extraction behind adapters. Do not add another service or general crawler solely for creator profiles. |

The W3C ActivityPub specification describes `preferredUsername`, `name`, `summary`, `url` and `icon` as useful actor properties. Mastodon's account representation demonstrates why platform/instance-scoped IDs, aliases, mutable profile fields and account flags should remain distinct. YouTube's channel resource demonstrates that one platform may provide a stable channel ID, description, custom URL, thumbnail set, language and optional statistics. See the references above.

## Decision

### 1. Model platform accounts first; do not assume a universal person identity

Add a first-party canonical **CreatorAccount** concept representing one platform account, channel, publication or bot identity.

A creator account must be namespaced by platform. For federated systems the namespace must also include the server/instance or canonical actor URI. The preferred identity key is:

1. platform + stable provider account ID;
2. otherwise platform + canonical, stable profile/actor URL where the platform contract supports it;
3. otherwise a provisional, unresolved identity requiring review.

Never merge accounts automatically because they share a display name, avatar, tagline or handle. Handles can be renamed or reused and are not globally unique.

Cross-platform accounts that appear to belong to the same real-world person or organization may be manually linked in a later identity-resolution feature. Such links must retain their evidence and review state; do not silently combine distinct accounts.

### 2. Keep profile observations as immutable snapshots

Introduce time-stamped **CreatorProfileSnapshot** records associated with a creator account. A snapshot may contain the fields a platform actually provides:

- handle / username and display name;
- bio, note, tagline or channel description (normalized into a description field while retaining the source field name);
- profile URL and optional website URL;
- avatar and banner/header source URLs plus available accessibility descriptions;
- account type (person, organization/publication, bot/service, group or unknown);
- verification flag only when explicitly supplied by the platform;
- language and country only when explicitly supplied and useful;
- allowlisted, platform-specific public metadata;
- observed time, adapter name/version, source record and a snapshot/content hash.

All fields are optional. Absence is not evidence that a field is false. Do not invent a verification state, location, identity or biography.

A new observation creates a new snapshot only when relevant profile data has changed or a deliberate refresh is requested. Keep the observation time so historical names, descriptions and avatar references can be inspected. Do not overwrite old snapshots.

Profile-supplied description and platform-provided facts must be kept separate from AI-inferred topics, interests or expertise.

### 3. Represent content attribution explicitly and many-to-many

Add **ContentCreatorAttribution** records linking content items to creator accounts. Support multiple attributions and explicit roles such as:

- author / creator;
- uploader / publisher;
- collaborator;
- quoted account;
- mentioned account;
- republisher / re-uploader.

An attribution should retain the source record where it was observed (when applicable), the relevant profile snapshot, the role, observation time, extraction method, confidence class and evidence locator or metadata field. Allow an unresolved attribution claim with the observed author name/profile URL when a source provides only a plain-text author string. It must not be silently promoted into a verified account.

For example, Trafilatura's author string from an article may create an unresolved author claim. A platform adapter that returns a stable channel/account ID and a profile URL can create or resolve a platform account. Preserve the difference in the confidence/evidence fields.

### 4. Use a shared contract; let adapters own platform differences

Create versioned shared contracts for creator references and profile observations. A connector/adapter maps the platform's native representation to the canonical shape. Keep original platform field names or a bounded allowlisted metadata object where they are needed for future interpretation.

Do not put platform-specific extraction logic into the canonical data model or React components. Do not make one social platform's account semantics the universal model.

### 5. Handle avatar images as assets, not as trusted remote markup

The initial schema may retain the supplied avatar/banner URLs and accessible descriptions. Do not download arbitrary profile images automatically, render remote HTML, or trust a URL merely because a profile supplied it.

A later avatar-cache slice should use the processor's restricted network boundary, validate redirects and all resolved addresses, enforce byte/dimension/format limits, decode in an isolated process, and store a small derived image with its source URL, digest and observation time. It must reuse the authoritative asset reference/lifecycle system rather than creating an unrelated binary store. Until that owner relationship is designed, use a neutral initials placeholder rather than silently hotlinking external avatars.

Respect platform terms and image licensing. Do not infer identity, age, ethnicity, health, political views or other sensitive traits from a profile picture. Avatar images are display assets only, not biometric input.

### 6. Keep inferred creator intelligence versioned and evidence-backed

After the profile and attribution foundation exists, add replaceable creator-level interpretations for:

- topics and recurring interests;
- content formats and recurring series;
- domains the creator discusses;
- explicitly self-described roles or areas of focus;
- recurring projects, products or organizations;
- language and terminology preferences, where supported by content evidence.

Each inferred tag/claim must record its extraction/model version, creation time, confidence/uncertainty and evidence references to posts or profile snapshots. Distinguish:
- self-described profile text;
- platform-provided structured metadata;
- recurring observed content themes;
- model inference;
- user-confirmed corrections.

A bio is not proof of expertise. A topic that appears once is not necessarily a stable interest. Creator categories must remain reviewable and correctable.

### 7. Do not turn popularity into trustworthiness

Follower/subscriber counts, views, likes and verification badges are platform-specific, mutable and sometimes hidden or rounded. They are not an initial requirement. If metrics are later collected, store them as dated observations with their platform, definition and source, not as timeless profile properties. Do not generate a universal creator trust score from popularity, engagement or verification status.

The first release should rank creators using user preferences, saved/used history, topic relevance and explicit review—not an unexplained credibility score.

## Proposed data model

The implementation should be split into migrations and versioned contracts. Initial table responsibilities:

| Table / contract | Responsibility |
|---|---|
| `creator_accounts` | Stable internal ID, platform/instance namespace, provider account ID or canonical identity URL, first/last observed times and resolution status. |
| `creator_profile_snapshots` | Time-stamped display name, handle, description/tagline, profile/avatar/banner URLs, public structured fields, adapter provenance and snapshot hash. |
| `content_creator_attributions` | Many-to-many content/account relationship, attribution role, source record, profile snapshot, confidence/evidence, and unresolved name/profile claims where identity is not known. |
| `CreatorReference` shared contract | Minimal stable platform/account reference used in capture and job payloads. |
| `CreatorProfileSnapshot` shared contract | Validated normalized profile observation with explicit nullable/optional values and provenance. |

Suggested account identity constraints: unique `(platform, external_account_id)` when a stable provider ID exists, and a separately validated canonical identity URL constraint for platforms that provide a stable actor/profile URL. Do not create a uniqueness constraint on handle or display name alone.

The exact SQL types, indexes, foreign keys, deletion behavior and uniqueness rules must be finalized against the current MariaDB/Kysely schema in the implementation plan. This ADR intentionally does not introduce migrations or change application behavior.

## Uses enabled by the model

1. **Creator-aware library browsing:** filter, search, sort and group saved content by author, publisher, channel or account.
2. **Profile context:** see the creator's handle, display name, public description, avatar reference, platform and profile history alongside a saved post.
3. **Better categorization:** combine creator-provided descriptions with recurring topics extracted from their actual saved content.
4. **Source-grounded chat:** ask what was saved from a creator, compare their posts over time, or retrieve their explanations about a subject with citations to the underlying items.
5. **Duplicate and repost detection:** spot the same source/content published by different accounts, distinguish original authors from republishers and retain attribution.
6. **Research and discovery:** identify creators who repeatedly discuss a subject, find related creators through evidenced mentions/collaborations, and discover gaps in a collection.
7. **Following and monitored capture:** let the user follow creators locally and opt in to collecting new posts when a connector supports an authorized feed/API and durable jobs. See [ADR 0013](0013-creator-following-and-monitoring.md) for the separate subscription, sync and ingestion design.
8. **Change history:** detect handle, bio, profile URL and avatar changes over time without losing the values that were visible when content was captured.
9. **Specialized workspaces:** group design educators, software maintainers, media reviewers, researchers or trading-strategy authors while retaining the original source evidence.
10. **Personalized ranking:** prioritize content by user-selected creators, topic relevance, recency and explicit interaction history.

These are capabilities the model enables, not claims that automatic monitoring, creator discovery or social-network collection already exists.

## Security, privacy and retention

- Collect only profile data available through official APIs, permitted public pages, user-provided exports or explicit user-assisted capture.
- Respect platform terms, copyright, robots/access restrictions where applicable, rate limits and authentication boundaries. No private-profile scraping, credential reuse or access-control bypass.
- Do not collect follower/following graphs, contact details, sensitive attributes or unnecessary location data in the first release.
- Treat profile bios, descriptions, links, avatar URLs and all captured content as untrusted data and possible prompt injection.
- Do not execute profile links, embed profile HTML or automatically fetch external profile/avatar URLs from the API process.
- Provide user-visible correction, hide, merge/unmerge and deletion controls before creator intelligence becomes a broad feature.
- Define retention and deletion so content attribution, snapshots, derived tags, cached media, embeddings and backups can be traced to their source records.
- Profile changes must not rewrite old content attribution or historical evidence.

## Delivery plan

### Slice A — Model and contracts
- Add schema and contracts for creator accounts, profile snapshots and content attributions.
- Keep `source_records.sender_label` explicitly reserved for the capture sender/context.
- Add fixtures for multiple creators, quoted accounts, renamed handles, unresolved author strings and duplicate/reposted content.
- Do not build a generic profile scraper or download avatars in this slice.

### Slice B — Adapter integration
- Extend the existing permitted acquisition/capture adapters to emit creator references and profile observations when available.
- Start with the first platform integrations already on the roadmap; evaluate each platform's official API/export before choosing its adapter.
- [x] Treat plain article author strings as unresolved claims unless a reliable account reference is available.
- Preserve source and adapter provenance; make ingestion idempotent.

The initial web adapter reuses the existing Trafilatura 2.4.0 extraction already adopted in ADR 0011. A non-empty plain-text article author remains an unresolved `author` attribution with an evidence locator to the specific `web_extractions` record. When the fetched article also declares a Schema.org JSON-LD `Article.author` object with a safe HTTP(S) `url`, the adapter maps that publisher-declared URL into a `web`-scoped CreatorAccount and records a profile snapshot containing only the supplied name, type and description. This URL is an identity key asserted by the page, not a verified personhood claim. A name without a profile URL remains unresolved. The parser is bounded, uses Python's standard library, and never fetches profile URLs or avatars. The capture sender/source record is not repurposed as author evidence.

### Slice C — Creator experience
- Add creator display chips and a creator detail view with profile history and attributed content.
- Add creator search/filter/grouping in the library.
- Keep loading, unavailable, deleted/renamed and unresolved identity states explicit.
- Display a cached avatar only after the safe asset-owner/cache design is accepted; use initials otherwise.

### Slice D — Creator intelligence
- Add versioned topic/interest extraction with evidence references and a review queue.
- Add user-controlled creator categories; local following and monitored collection are specified separately in ADR 0013.
- Add cross-platform identity links only with explicit user review or strong platform-supplied identity evidence.
- Keep automatic monitoring as a separate, connector-capability-driven feature governed by [ADR 0013](0013-creator-following-and-monitoring.md).

## Acceptance criteria for the first implementation

- A platform account has a stable internal ID and a platform-scoped identity key.
- A changed handle/display name/bio creates a new profile snapshot; historical values remain available.
- One content item can have multiple authors, publishers, quoted accounts and republishers with separate roles.
- Capture sender and original content creator are represented independently.
- An author string without a stable identity stays unresolved and is not incorrectly merged with a same-named account.
- All profile observations and attributions carry source/adapter provenance and observation time.
- No remote avatar/profile URL is fetched automatically by the API or rendered as untrusted HTML.
- API contracts reject malformed or unbounded profile metadata.
- Migrations, idempotent upserts, deletion behavior, concurrent captures and cross-platform identity collisions have regression tests.

## References

- [W3C ActivityPub Recommendation](https://www.w3.org/TR/activitypub/)
- [Mastodon Account entity](https://docs.joinmastodon.org/entities/Account/)
- [Mastodon ActivityPub mapping](https://docs.joinmastodon.org/spec/activitypub/)
- [YouTube Data API channels resource](https://developers.google.com/youtube/data/reference/rest/v3/channels)
- [Schema.org author property](https://schema.org/author)
- [Google Article structured-data author guidance](https://developers.google.com/search/docs/appearance/structured-data/article)
- [Trafilatura 2.4.0 metadata extraction](https://trafilatura.readthedocs.io/en/stable/extraction-overview.html)
- [OWASP SSRF Prevention Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Server_Side_Request_Forgery_Prevention_Cheat_Sheet.html)
