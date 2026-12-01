# ADR 0015: MariaDB full-text search for the local content library

- **Status:** Accepted and implemented
- **Date:** 2026-12-01
- **Scope:** Initial keyword search across saved content metadata, original text notes and permitted webpage extraction text.

## Context

The Inbox previously loaded only the newest 50 content items and performed a case-insensitive substring filter in the browser. Search therefore missed older records and could not find article text stored separately in `web_extractions`. The first library milestone needs server-side search across the complete saved corpus, stable pagination and relevance ordering without introducing another runtime service.

The application already uses MariaDB 11.8 LTS as its source of truth in a local-first, single-node modular monolith.

## Open-source and reuse review

| Candidate | Fit, licence and operating cost | Decision |
|---|---|---|
| MariaDB 11.8 InnoDB FULLTEXT | Already deployed and backed up with the application database. Native FULLTEXT indexes and MATCH ... AGAINST provide relevance-ranked keyword matching, including Boolean-mode prefix search. No extra container, data copy, dependency or indexing worker is required. | **ADOPT for initial library search.** Use migration-managed indexes and parameterized queries. |
| Meilisearch Community Edition | Self-hostable search engine with strong typo-tolerant and richer search capabilities. The Community Edition is MIT-licensed, while separately supplied dependencies and enterprise features have their own terms. It adds a service, independent index persistence, synchronization/reindexing, backup and upgrade responsibilities. | **DEFER.** Reconsider if user testing or workload benchmarks show that MariaDB cannot meet typo-tolerance, multilingual, faceting or hybrid-search needs. |

MariaDB documents InnoDB full-text indexes and Boolean-mode prefix matching. The default InnoDB minimum token size is three characters, so shorter terms are not indexed. The initial implementation explicitly treats words shorter than three characters as unsearchable rather than claiming fuzzy or arbitrary-substring matching.

The default InnoDB stopword list also omits common terms such as "the" and "and". Because each searchable query token is emitted as a required Boolean-mode prefix term (`+token*`), leaving stopword filtering enabled can cause valid multiword searches to return no matches. The search indexes are therefore intentionally created with `innodb_ft_enable_stopword=OFF`. Both supported Compose configurations set this at MariaDB startup; CI applies and verifies it before migrations, and migration 009 fails fast if the setting is enabled. The three-character minimum remains in place. Indexes will include common words, trading some index size for predictable required-term matching.

## Decision

1. Keep MariaDB/Kysely as the only search persistence boundary; do not add Meilisearch, Typesense, Elasticsearch/OpenSearch or a second index service in this milestone.
2. Add composite InnoDB full-text indexes to:
   - `content_items(title, summary, raw_text, canonical_url)`;
   - `web_extractions(title, extracted_text)`.
3. Search both indexes and merge hits by content ID. Use the strongest score for an item, then order by relevance, capture time and ID for deterministic pagination.
4. Normalize the query with Unicode NFKC and lowercase it. Extract Unicode letter/digit tokens, discard terms shorter than three characters, and convert each remaining term into a required prefix token. This provides AND semantics and prevents user input from becoming raw MariaDB Boolean operators.
5. Pass every search expression, filter, limit and offset as a bound SQL parameter. Reject query strings longer than 120 characters, limits above 100 and offsets above 10,000.
6. Exclude soft-deleted content. Support the existing Inbox kind filters and return a matching-result count for pagination.
7. Debounce search input in the browser, abort stale requests, and offer an explicit Load more action. Do not fetch the full corpus into React state.
8. Do not search raw uploaded binaries, creator profile history, source-message metadata or future OCR/transcription outputs in this slice. Those become searchable only after they are represented in an indexed text domain with clear provenance.
9. Keep original source records and extraction snapshots unchanged; the indexes are derived database structures and are recreated by migrations.

## Consequences and follow-up

- Search covers titles, summaries, saved note text, canonical URLs and extracted webpage text.
- Search is local and updates with MariaDB writes; no queue, external network call or new runtime dependency is introduced.
- Prefix matching supports partial word starts, but not arbitrary infix matching, misspelling correction, stemming, personalized ranking or semantic similarity.
- MariaDB's configured tokenizer, stopword list and minimum token size affect results. Changing those server settings requires rebuilding indexes and repeating search tests.
- Content-level tags/collections, attachment OCR, audio/video transcripts and hybrid/vector retrieval remain separate roadmap milestones.

## References

- [MariaDB Full-Text Index Overview](https://mariadb.com/kb/en/full-text-index-overview/)
- [MariaDB MATCH ... AGAINST](https://mariadb.com/kb/en/match-against/)
- [Meilisearch repository and Community Edition licence](https://github.com/meilisearch/meilisearch)
