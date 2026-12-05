# Architecture

## Goals

Build a local-first system that accepts links, files and messages from multiple sources; preserves permitted source material; extracts structured knowledge; relates it to projects and concepts; and supports controlled AI-assisted actions.

## Architectural shape

Start with a modular monolith and one separately deployable processing service:

- **Web:** presentation layer only; no direct database or connector credentials.
- **API:** application boundary and owner of durable business state.
- **Contracts:** versioned schemas for requests, events and jobs.
- **Processor:** isolated Python runtime for media and model-heavy operations.
- **MariaDB 11.8 LTS:** source of truth for content metadata, permissions, relationships, jobs, audit history, full-text search and initial vector retrieval.
- **Local filesystem:** original and derived binary assets, addressed by stable asset IDs.
- **Valkey:** queue coordination and transient queue state; it is not the system of record.
- **BullMQ:** preferred job-queue library candidate, pending a Windows/Docker proof of concept. Keep it behind a first-party queue interface.
- **Ollama:** optional local inference provider behind a model-provider interface.
- **Qdrant:** not deployed in the first release. Reconsider only if measured vector-search needs exceed MariaDB's native vector capabilities.

MariaDB Community Server 11.8 makes native vector search generally available in an LTS release. The current image is pinned to the 11.8.10 maintenance release. MariaDB vector indexes are dimensionality-specific and only one vector index can be defined per table; use a separate embedding table for each incompatible model/dimension space. Keep the query form compatible with the MariaDB vector-index optimizer. See ADR 0004 and the open-source evaluation.

## Runtime packaging

The portable single-host deployment is defined by the root `compose.yaml`: Nginx serves the static web build and proxies same-origin API paths; a one-shot migration container gates API startup; MariaDB and the asset store use persistent named volumes. The internal backend network is isolated from host port publishing, and the web entry point binds to loopback by default. `infra/docker-compose.yml` remains the infrastructure-only option for host-native development. See [ADR 0009](decisions/0009-docker-first-runtime.md).

## Core pipeline

1. **Capture:** accept a URL, text, file or authorized integration event.
2. **Normalize:** canonicalize URL, identify platform and create a durable content record.
3. **Acquire:** fetch permitted metadata and accessible media through a platform adapter.
4. **Preserve:** store original source reference and downloaded asset with checksum/provenance.
5. **Understand:** run OCR, transcription, frame analysis, document parsing and domain extractors as applicable.
6. **Structure:** validate output against typed schemas; distinguish explicit facts, inference and unknowns.
7. **Connect:** attach topics, concepts, projects, collections and relationships.
8. **Retrieve:** index text and embeddings for hybrid search and grounded chat.
9. **Propose:** create action proposals with evidence, policy and permission requirements.
10. **Execute:** execute only actions permitted by policy and user approval.

## Key boundaries

### Connectors

A connector translates a platform's authorized API, export, bot or user-assisted capture mechanism into the canonical capture contract. It reports its capabilities and limitations. It does not own the content database or AI interpretation.

### Creator identity and attribution

Creator accounts are first-class platform-scoped identities shared by the capture, acquisition, processing, search and domain-workspace modules. Keep four distinct records/responsibilities:

- **Capture source:** how and when the app received an item. The existing source sender/context (for example, a Telegram forwarder) is not necessarily the content author.
- **Creator account:** the platform account, channel, publication or bot that may have authored, uploaded, published, quoted or republished the content. Prefer a stable platform ID; use instance-aware identity for federated platforms.
- **Profile snapshot:** the public profile values observed at a specific time, including display name, handle, bio/tagline, profile URL and avatar/banner references. Profile values are mutable; keep history rather than overwriting.
- **Content attribution:** a many-to-many content relationship with an explicit role, source record, profile snapshot, confidence and evidence.

Adapters map native platform account objects to versioned shared creator contracts. Platform-specific field names and semantics stay in adapters or allowlisted metadata; they do not leak into the canonical content model. A plain article-author string is an unresolved attribution claim until a stable account identity can be established. Do not merge accounts across platforms based on matching names, handles or pictures.

Profile text is self-description, not validated expertise. Creator interests and topic classifications are replaceable AI/user interpretations with evidence to profile snapshots and authored content. Keep self-described fields, platform-provided facts, observed recurring content themes, model inferences and user-confirmed corrections separate.

Do not automatically download or hotlink avatar URLs. A later avatar-cache adapter must use the restricted processor network, SSRF controls, byte/dimension/format limits and the shared asset lifecycle. Until creator-owned asset references are supported, show a neutral placeholder. Do not infer sensitive traits from avatars or generate popularity-based creator trust scores.

See [ADR 0012](decisions/0012-creator-identity-intelligence.md) for the data model, reuse review, security boundaries and staged delivery plan.

### Creator subscriptions and monitored capture

A creator **Follow** is a local library subscription; it does not follow, friend, subscribe to or otherwise modify the user's account on the source platform. Keep two independent choices: whether the creator is followed in this library, and whether automatic collection of new content is enabled. Following alone must never trigger background collection.

A connector advertises monitoring capabilities explicitly. Prefer, in order where supported and authorized: platform push/webhook events; official API endpoints with incremental cursors; standards-based ActivityPub outboxes or RSS/Atom feeds; and user-provided exports or explicit manual refresh. Use a permitted page-acquisition adapter only when that platform and source allow it. If none of these mechanisms is available, the creator can still be followed and refreshed manually, but the UI must say automatic collection is unavailable.

Persist subscription preferences and monitor cursors in MariaDB. The durable scheduler should select due monitor states and enqueue versioned, idempotent jobs through the existing first-party queue boundary. Valkey/BullMQ coordinates execution; it is not the source of truth for whether a creator is followed, which items have been observed, or when a source is next due. Do not introduce a second scheduler or agent runtime for this feature.

Each connector owns its polling strategy, cursor semantics, rate limits and supported filters. Prefer incremental cursors, conditional HTTP requests and event delivery over repeated full-history scans. Batch work by platform/source, apply global and per-account concurrency limits, honour response rate-limit headers and Retry-After, and back off with jitter after failures. Do not promise real-time delivery; show the last successful check, next scheduled check and connector status.

Every newly discovered post passes through the existing capture, normalization, deduplication, acquisition and processing pipeline. Use the platform content ID as the primary idempotency key where available, with canonical URL as a secondary signal. When an item already exists, attach the new source/creator attribution instead of creating a duplicate content item. Media downloads remain subject to connector capabilities, user settings, size limits, terms and the shared asset lifecycle.

The UI must provide pause/resume, unfollow, manual sync, content-type filters, an explicit initial-backfill choice and a clear automatic-collection toggle. Pausing or unfollowing stops future checks but does not silently delete previously captured items. A source that requires renewed authorization, is rate-limited, is unavailable or does not support monitoring must expose that state rather than retry indefinitely.

See [ADR 0013](decisions/0013-creator-following-and-monitoring.md) for the subscription/state model, protocol and parser reuse review, scheduler behaviour, user controls, security requirements and delivery plan.

### Acquisition adapters

Adapters resolve and retrieve platform content where legally and technically accessible. They must be isolated from internal networks and revalidate redirect destinations. A failed fetch must not discard the submitted URL or original message context. Prefer maintained acquisition tools such as yt-dlp behind a narrow adapter; platform access rules and tool-specific licences still apply.

### Processing jobs

Jobs carry IDs, versioned payloads and asset references. Do not pass large binary payloads through Valkey or application APIs. Jobs must be observable, retry-safe and idempotent where possible. Assume at-least-once delivery and persist durable job state in MariaDB.

### AI providers

Model calls go through provider interfaces. Store model/provider, model version, prompt/skill version, schema version and output status with each extraction. Cloud inference must be opt-in and disclose data egress. Model weights have licences separate from the inference runtime.

### Assets and documents

Original files live in the local asset store. Parsing and transcription tools operate on controlled copies or stable asset references. Never treat a temporary parser workspace as the permanent archive. Evaluate Docling for complex document parsing and faster-whisper for transcription; benchmark OCR engines before choosing a default.

### Search and embeddings

MariaDB is the initial system of record and vector index. Store the embedding model, version and dimensions with every embedding record. Keep embeddings rebuildable from retained source text/assets. Because MariaDB's vector index is dimensionality-specific and limited to one vector index per table, separate incompatible embedding spaces into separate tables. Qdrant is an optional later replacement or supplement if benchmarks demonstrate a need for multiple vector collections, advanced filtered retrieval or independent scaling.

### Durable processing jobs

MariaDB owns processing-job state and ordered transition history. Queue infrastructure is a delivery/coordination mechanism only; workers receive versioned job types plus stable content/asset references, then update the durable record through the processing-job service. Idempotency keys, bounded attempts, cancellation and progress transitions belong to this shared lifecycle. Do not put original binary data, credentials, model prompts or stack traces into queue payloads or event messages.

The current API slice persists webpage extraction runs and exposes job history, date-range summaries, retry and queued-cancel operations. The Activity workspace reads this durable MariaDB history as its reporting source. Extraction remains synchronous until the BullMQ/Valkey worker integration passes the local validation gate.

### Domain workspaces

- **Design:** screenshot interpretation, design tokens, component trees and code generation. Evaluate screenshot-to-code as a generation prototype; generated projects must run in a restricted workspace.
- **Trading:** rule extraction, strategy modules, validation, backtesting and code export. Strategy specifications and composition rules remain first-party product logic; external engines such as LEAN are optional backtest adapters only.
- **Media:** title identification, watchlists and controlled Radarr/Sonarr API actions.
- **Research:** source-backed notes, concepts and comparisons.

Domain workspaces reuse content, assets, search and chat, but domain-specific logic stays in its own module.

## First-release non-goals

- Microservices for every connector or domain.
- Fine-tuning foundation models.
- Autonomous execution of trades.
- Unrestricted scraping or bypassing platform access controls.
- Multi-tenant hosted SaaS architecture.
- Embedding a complete third-party knowledge application as our product shell.
- Building a custom workflow engine before core user journeys are proven.
- Operating a separate vector database before native MariaDB vector search is benchmarked.

## Evolution criteria

Extract a new deployable service only when there is evidence of independent scaling needs, a different security boundary, a distinct runtime requirement, or a team/ownership boundary. Add Qdrant only when its advantages are demonstrated with our representative corpus and retrieval benchmarks. Prefer module boundaries and contracts before service boundaries.
