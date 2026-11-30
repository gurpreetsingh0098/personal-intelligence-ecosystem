# Canonical data model

The relational database is the source of truth. Search indexes, embeddings, thumbnails and other derived artifacts are rebuildable from retained originals and structured records.

## Core entities

| Entity | Purpose | Important properties |
|---|---|---|
| content_item | Canonical saved item | kind, status, title, summary, canonical URL, created/updated timestamps |
| source_record | Where/how the item was captured | platform, original URL, external ID, capture sender/context, capture time |
| creator_account | Platform-scoped creator/publisher identity | platform namespace, stable external ID or canonical identity URL, resolution state |\n| creator_profile_snapshot | Time-stamped creator profile observation | handle, display name, bio/tagline, profile/avatar URLs, adapter provenance, observed time |\n| content_creator_attribution | Evidence-backed content-to-creator relationship | creator account, role, source record, profile snapshot, confidence and evidence |\n| asset | Local binary or derived artifact | storage key, MIME type, size, checksum, role, parent asset |
| processing_job | Durable processing lifecycle | job type, status, attempts, priority, input/output refs, error details |
| extraction | AI or deterministic interpretation | schema version, model/provider, prompt/skill version, output JSON, confidence |
| evidence_ref | Provenance for extracted facts | content/asset ID, timestamp range, page, frame or region locator |
| embedding | Rebuildable semantic representation | entity ref, model/provider/version, dimensions, vector, created time |
| tag | User and system labels | name, namespace, origin |
| concept | Reusable knowledge unit | type, canonical description, review state |
| relationship | Typed links between entities | source, target, relation type, provenance |
| collection | User-curated group | title, description, ordering |
| project | Work context | title, description, status |
| conversation / message | AI chat history | scope, content, citations, provider metadata |
| skill / agent | Versioned reusable AI capabilities | definition, permissions, version, status |
| action_proposal / action_run | Controlled operations | proposed action, policy decision, approval and result |

## Design rules

1. **Separate source from interpretation.** Never overwrite original source metadata with model-generated claims.
2. **Keep provenance.** Every extracted claim should point to one or more evidence references when evidence exists.
3. **Support multiple classifications.** An item may appear in multiple topics, projects and collections without duplicating the original record.
4. **Version schemas.** Store schema versions for extractions and jobs so old records can be migrated or reprocessed deliberately.
5. **Use stable IDs.** Queue and workflow messages should reference IDs, not copies of mutable database records.
6. **Retain failures.** A failed acquisition or extraction remains visible and retryable.
7. **Make derived data rebuildable.** Embeddings, thumbnails and normalized search documents can be regenerated from retained source data.
8. **Model uncertainty.** Distinguish explicit, inferred, conflicting and unknown information.
9. **Record embedding provenance.** Every vector is tied to a model/provider, model version, dimension and normalization policy.
10. **Do not assume one universal embedding space.** MariaDB's vector indexes are dimension-specific and permit one vector index per table. Use separate tables for incompatible model/dimension spaces, or evaluate Qdrant if the resulting schema becomes impractical.

## Identity and duplication

Use a stable internal UUID for each content item and asset. Keep separate deduplication signals:

- normalized/canonical URL;
- platform + external content ID;
- cryptographic file checksum;
- perceptual image/video similarity (later capability).

A duplicate capture may create a new source record linked to an existing content item rather than duplicating assets.

## Retention and deletion

Deletion must account for original assets, derived assets, transcripts, embeddings, caches and external integration references. Provide soft-delete/recovery semantics initially, then a controlled purge process with an audit event. Define backup retention separately from application retention.


## Assets

Original files and derived artifacts are stored outside MariaDB on the local filesystem. The \`assets\` table stores metadata and a stable asset ID:

| Field | Meaning |
|---|---|
| \`id\` | Stable UUID referenced by the API and UI |
| \`content_id\` | Parent content item; metadata is deleted with the parent row |
| \`role\` | \`original\`, \`thumbnail\`, \`preview\` or \`transcript\` |
| \`storage_key\` | Internal content-addressed key; never a user-controlled path |
| \`original_filename\` | Sanitized display/download name, not a filesystem path |
| \`media_type\` | Reported media type, retained as metadata only |
| \`byte_size\` | Actual byte count measured during streaming |
| \`sha256\` | SHA-256 of the exact stored bytes |
| \`created_at\` | Time the asset metadata was recorded |

The initial local object layout is:

    <ASSET_STORAGE_ROOT>/
      .staging/                 temporary, incomplete uploads
      objects/
        sha256/
          <first-two-hex>/
            <full-sha256>

The object key is derived from the SHA-256 digest, not from the original filename. Equal byte streams share one physical object; MariaDB metadata remains scoped to the content item, checksum and asset role. The API accepts bounded raw file streams, hashes bytes while writing, syncs the completed temporary file, publishes it atomically on the same filesystem, and can recompute checksum and byte size on request.

The metadata unique key \`(content_id, sha256, role)\` makes retries idempotent for an identical file attached to the same content item and role. \`assets.content_id\` references \`content_items.id\` with \`ON DELETE CASCADE\`.

**Lifecycle note:** deleting metadata does not yet reclaim content-addressed files because a physical object may still be referenced by another content item. An orphan/refcount-aware garbage collector is a separate follow-up and must not delete objects based on a single row deletion.

## Creator identity and content attribution

Creator identity is separate from the source record that describes how the app received an item. For example, the person who forwarded a video to a capture bot is not necessarily the creator who uploaded it. Never overload `source_records.sender_label` with creator information.

Use three linked concepts:

1. **Creator account:** one identity on one platform or platform instance. Prefer a stable provider account/channel ID; otherwise use a platform-supported canonical profile/actor URL. Handles and display names are mutable labels, not identity keys. An account without a stable identifier remains provisional until reviewed.
2. **Creator profile snapshot:** an immutable observation of the public profile at a point in time. Store optional handle, display name, bio/note/tagline, profile URL, avatar/banner URLs and descriptions, platform-provided account type/verification/language, allowlisted platform metadata, adapter/version, observed time and a snapshot hash. Keep the profile history instead of overwriting earlier values.
3. **Content creator attribution:** a many-to-many relationship from content to creator accounts. Model roles such as author, creator, uploader, publisher, collaborator, quoted account, mentioned account and republisher. Retain the source record where the attribution was observed, the relevant profile snapshot, extraction method, confidence and evidence locator.

An attribution may remain unresolved when an article extractor only supplies a plain-text author name. Preserve the claim and its evidence; do not turn it into a creator account or merge it with a same-named person automatically.

### Identity rules

- Namespace identity by platform and, where needed, instance/server. The same handle on two services is two accounts unless explicitly linked.
- Prefer platform-provided stable IDs. A renamed handle must continue to point to the same account when the stable ID is unchanged.
- Never automatically merge accounts based only on handle, display name, avatar, biography or apparent similarity.
- Cross-platform identity linking is a later, user-reviewed operation with evidence and merge/unmerge history.
- Account type (person, organization/publication, bot/service, group or unknown) is distinct from verification status. A missing platform field means unknown, not false.
- Preserve raw self-description separately from AI-generated interests, topics or expertise claims.

### Profile images

The initial creator model stores avatar/banner source URLs and any platform-provided accessibility descriptions. It does not automatically download images or hotlink them in the UI. A later thumbnail-cache implementation must use the restricted processor network, validate redirects and resolved IPs, enforce byte/dimension/format limits, isolate decoding and store the resulting derived media through the authoritative asset lifecycle system. Until creator-owned asset references are designed, use an initials placeholder instead of silently fetching remote images.

### Derived creator intelligence

Creator topics, recurring interests, content formats, areas of focus and relationships are replaceable interpretations, not identity fields. Store them as versioned extractions or typed relationships with model/provider, schema/prompt version, creation time, confidence and evidence references to profile snapshots or authored content.

Distinguish self-described profile fields, platform-provided structured metadata, observed recurring content themes, model inference and user-confirmed corrections. A bio is not proof of expertise, and a single post is not proof of a stable interest.

Do not use follower counts, view counts, likes or verification badges as a universal trust score. If metrics are later needed, store dated observations with their platform-specific definition and source rather than timeless profile attributes.

### Creator data enables

- Library filters, search, grouping and sorting by creator/account.
- Creator detail pages and historical profile views.
- More useful categorization using both profile self-description and recurring content themes.
- Grounded questions such as “What have I saved from this creator?” with citations to individual posts.
- Original-author versus republisher attribution and duplicate/repost detection.
- Research and discovery of creators who repeatedly discuss a topic.
- User-managed favorites/watchlists and authorized new-content processing once durable jobs and permitted feeds exist.
- Change history for handles, descriptions, profiles and public metadata.
- Reuse across design, media, research and trading workspaces without losing source attribution.

These are capabilities enabled by the model; monitoring, discovery and social-graph collection require separate authorized connectors and user controls.

