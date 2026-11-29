# Canonical data model

The relational database is the source of truth. Search indexes, embeddings, thumbnails and other derived artifacts are rebuildable from retained originals and structured records.

## Core entities

| Entity | Purpose | Important properties |
|---|---|---|
| content_item | Canonical saved item | kind, status, title, summary, canonical URL, created/updated timestamps |
| source_record | Where/how the item was captured | platform, original URL, external ID, author, message context, capture time |
| asset | Local binary or derived artifact | storage key, MIME type, size, checksum, role, parent asset |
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
