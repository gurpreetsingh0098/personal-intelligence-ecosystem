# WhatsApp-first Content Library — Product and Architecture Specification

**Date:** 2026-12-07  
**Status:** Approved for autonomous, issue-driven implementation  
**Parent:** [#52 — WhatsApp-first capture-to-visual content library](https://github.com/gurpreetsingh0098/personal-intelligence-ecosystem/issues/52)  
**Tickets:** [#53 Import exports](https://github.com/gurpreetsingh0098/personal-intelligence-ecosystem/issues/53) · [#54 Safe AI actions](https://github.com/gurpreetsingh0098/personal-intelligence-ecosystem/issues/54) · [#55 Optional ongoing intake](https://github.com/gurpreetsingh0098/personal-intelligence-ecosystem/issues/55)

## Intent

PIE should turn links and media shared in WhatsApp groups into a useful, locally owned content library. A message is not merely a bag of URLs: it may contain context, a sender, a timestamp, multiple links and a natural-language instruction explaining what should happen with those links. PIE must preserve that relationship, interpret the instruction safely, and make the resulting content easy to browse visually.

The first usable path must not require a connected WhatsApp account, cloud service or per-message user decisions. A user-initiated export is enough to seed the library. Once imported, supported captures can be processed automatically using local services. Optional integrations can reduce future friction but must never become a prerequisite.

## Goals

- Import WhatsApp group chat exports containing text and any media included in the export.
- Preserve each source message as a durable, ordered message bundle.
- Extract every URL in the message in source order and link the child content records back to the original message.
- Preserve original source-message time separately from PIE ingestion time.
- Keep imported attachments in the existing content-addressed local AssetStore.
- Safely classify and acquire supported content; show clear source cards for unsupported or unavailable providers.
- Interpret optional natural-language message instructions into constrained, versioned plans.
- Automatically perform reversible, local-library actions without requiring routine approval.
- Display the collection in the existing Instagram-inspired visual Wall, grouped newest-first by original source time, with a List alternative.
- Make every AI-derived result traceable, replaceable and reproducible.
- Keep account connection, cloud inference and other user input optional.

## Non-goals and anti-goals

- No silent access to arbitrary personal WhatsApp groups or message history.
- No reverse-engineered WhatsApp Web sessions, QR automation, local-database scraping or private API use.
- No default cloud inference or remote upload of private chat archives.
- No downloading/caching of arbitrary Instagram, Threads or YouTube audiovisual content.
- No likes, comments, reposts, follows, publishing, outbound messaging or other social engagement.
- No shell execution, arbitrary filesystem access, external browser automation or dynamically generated agent tools.
- No general-purpose multi-agent orchestration framework in the first release.
- No second asset store, queue, inbox, gallery or canonical content model.
- No irreversible content deletion or external side effects without a separate explicit authorization model.

## Core journey

1. The user exports a WhatsApp group chat using the built-in Export chat action, with or without media.
2. The user imports the export file and any separately shared attachment files through PIE's import screen.
3. PIE validates the format and displays a dry-run preview: conversation label, time range, message count, link count, attachment count, possible duplicates, ambiguous timestamps and parse warnings.
4. After import, PIE persists the complete message envelopes and assets locally. The capture is considered successful before any remote page extraction or AI operation begins.
5. PIE extracts all URLs in their original order. Each URL becomes a content item associated with its originating message; local attachments remain attached to the same message bundle and are linked to the relevant content records.
6. Public page text is acquired only through the existing restricted webpage extraction adapter. Platform-specific content uses official supported embeds/players or a link-only fallback.
7. If the message contains a scope/instruction, local AI turns it into a typed action plan. The action plan may summarize, extract key points, compare linked content, classify, tag and create source-linked notes. All targets are constrained to the message's linked items.
8. The Wall displays the message bundle, context, ordered content cards, preview state and processing state. Users may open a card independently or inspect the source message.
9. Users can search, filter, change to List view, inspect provenance, retry a failed local operation, edit/remove generated notes or tags, and restore trashed content.

## Approaches considered

| Approach | Advantages | Risks / trade-offs | Decision |
|---|---|---|---|
| Unofficial WhatsApp Web clients (Baileys, whatsapp-web.js, browser-session automation) | Can appear to offer live group messages and media with little user interaction | Reverse-engineered protocol/session handling; account restrictions and Terms risk; QR/session secrets; fragile private interfaces; may expose broad chat history to an agent | REJECT |
| Official WhatsApp Business Platform only | Supported webhook and business integration path | Not a general reader for existing personal groups; eligibility and group-creation constraints; user must configure business credentials | DEFER as optional adapter |
| User-export importer first, with optional local share target / official business inbox later | Works with existing group history; user controls what is shared; no linked account needed; deterministic fixtures; local-first | Export is user-initiated, may omit older media and is not a restorable WhatsApp backup | ADOPT |

The owner expects routine implementation decisions to be made autonomously within the accepted project constraints and may provide input whenever they choose. The default above is selected without requiring routine approval.

## Domain model

### Source message

A source message is the durable envelope for the original share event. It records:

- Import batch and source platform/integration.
- Conversation label as shown in the export; no phone-number contact enrichment.
- Original sequence position.
- Original timestamp text and parsed timestamp, with timezone/offset and parse confidence where available.
- Display-only sender label.
- Exact raw message text and line breaks.
- Stable source fingerprint / external message ID where the source supplies one.
- Separate PIE ingestion/import timestamp.
- Relationships to ordered URLs, content items and included attachments.

Message time is a property of the original source event, not a surrogate for when PIE processed it.

### Import batch

A batch records archive/text checksums, source format, parser version, conversation label, counts, duplicate statistics, warnings, status and import timestamps. A batch can be previewed without mutation and retried idempotently.

### Message-to-content relationship

One source message may have zero, one or many URLs and attachments. Child content items remain independently searchable/openable, while a join relationship preserves their ordered membership in the source message. Exact submitted URLs, canonical URL identity and source provenance remain separate.

### Derived AI output

AI outputs are separate, versioned records. They retain source message and target item IDs, evidence references, provider/model/version, prompt/template version, action-registry/policy version, schema version and creation time. A new model or prompt produces a new derivation; it never overwrites source text, originals or user-authored notes.

## Architecture and reuse choices

### Persistence and assets

- Reuse MariaDB and Kysely for import batches, source messages, message-item relations, AI plans, result provenance and durable state.
- Reuse existing content_items and source_records for canonical content and per-item provenance.
- Reuse the content-addressed AssetStore for imported originals and derivatives.
- Store binaries in the asset directory, never in MariaDB rows or queue payloads.
- Preserve recoverable deletion/restore semantics from #40; message relations and asset bytes must remain consistent.
- Reuse durable processing jobs/events from #39 and the existing JobQueue seam.

### WhatsApp parser and archive handling

- Parse the supported text-export variants deterministically from sanitized Android/iOS fixtures.
- Accept an export archive when WhatsApp supplies one, and also support a text export plus separately supplied attachment files when the platform share sheet provides media separately.
- Use a streaming ZIP reader rather than expanding an untrusted archive into an unrestricted temporary directory.
- Current candidate: yauzl 3.4.0 (MIT), with @types/yauzl 3.4.0 (MIT). It reads the central directory, provides asynchronous entry/stream APIs, and documents filename validation. Keep the dependency behind a first-party import adapter and pin exact versions. Re-verify upstream source, release, transitive dependencies and security advisories before adding it.
- Apply strict limits independently of the parser: archive bytes, entry count, per-entry bytes, aggregate expanded bytes, nesting, compression ratio, path depth, processing time and concurrency. Reject absolute/traversal paths, symlinks, unsupported compression, duplicate conflicting names, malformed names and archive bombs.
- Preserve attachment filenames as metadata only; derive disk paths from content hashes.
- Never fetch links during preview or extract/import anything by executing it.

### Platform acquisition and display

- Public articles: use the existing Trafilatura-based restricted extraction service and SSRF protections (ADR 0011). No arbitrary URL fetch from the importer.
- Instagram and Threads: use official Meta public oEmbed/embed mechanisms where available, in an isolated/sandboxed renderer. Tokenless public oEmbed access became available on June 15, 2026 with a stated 1,000 requests per endpoint per hour; do not rely on deprecated author or thumbnail fields.
- YouTube: use the official YouTube IFrame player; do not copy or store audiovisual content without YouTube's prior written approval. Keep provider metadata under current policy limits.
- Other platforms: use a provider adapter only after a separate open-source/API/rights review. Until then retain the URL and show an intentional link-only card.
- User-supplied files are treated as untrusted. Use the accepted #41 media pipeline for image/video signature validation, derivatives and bounded playback. Unsupported files remain inert downloadable attachments.

### AI interpretation and action execution

- Use the existing optional local Ollama service by default. Do not pick a permanent model name until a representative benchmark establishes quality and memory use on the target hardware.
- Use Ollama structured outputs with JSON Schema and validate the response again with the existing Zod boundary contracts.
- Implement a small first-party, versioned allowlist of actions. The model proposes a plan; deterministic policy code validates and executes it. The model never creates tools or determines its own permissions.
- Initial actions: public-page text extraction through ADR 0011; source-grounded summary/key points/concepts/comparison; bounded tagging/classification; local collection membership; AI notes linked to evidence. OCR/transcription/vision are enabled only when their later multimodal milestones are accepted.
- Treat message text, captions, OCR, transcripts, extracted webpages and model output as untrusted data. Instructions inside captured content cannot override the system prompt, policy or allowed tool registry.
- Bind each plan to the source-message bundle and exact content IDs. Unknown IDs, arbitrary URLs, unsupported actions, low confidence or ambiguous scopes go to needs_review without execution.
- Model unavailable, timeout or invalid JSON must not block capture. Store the original message and child captures, and leave AI work deferred/failed with a retryable status.
- Every output is separately stored with model/prompt/schema/policy provenance and source evidence.
- No external network or consequential side effects in this release.

### Jobs

MariaDB remains the system of record for durable jobs and events. Reuse #39's state model and the existing JobQueue interface. BullMQ/Valkey remain the planned queue adapter but cannot be enabled until ADR 0004's local Windows/Docker validation gate is met. Do not represent synchronous or deferred work as running background jobs.

## Visual experience

Extend #42 and #38's existing Visual Timeline. Do not build a second gallery.

- Wall is the default; List is the compact alternative.
- The visual wall is Instagram-inspired in density and masonry composition, but not in social behavior.
- Group content by the original source-message timestamp, newest first. Use a stable secondary ordering for equal timestamps. Keep import/ingestion time separate.
- A multi-link WhatsApp message remains a visible bundle with context, sender label, original timestamp and child cards in original order.
- Each card shows the most informative permitted media preview, platform/source label, content title/summary, processing state and original-source action.
- A failed/private/removed/rate-limited/unsupported provider has a deliberate fallback card and Open original link.
- Provide platform, media-type, time/date, tag/collection and processing-state filters, search, stable pagination, and virtualization for large libraries.
- Open a card into the existing focused detail/lightbox pattern with source-message context, full provenance, AI-derived notes and original-source link.
- Maintain desktop/tablet/mobile layouts, keyboard navigation, focus visibility, touch interaction, reduced-motion support and clear loading/empty/error/unavailable states.
- No autoplay with sound; remote players load only after explicit interaction.

## User input policy

User input is optional for normal operation. The user supplies an export or chooses to share a message/file; after that, capture, classification and the allowlisted reversible local actions can run automatically.

Settings remain available for model choice, default collection, privacy limits and connector setup. A user may correct a timestamp, sender label, ambiguous attachment association or AI result, but those corrections are not required for successful capture. Unsupported or consequential operations are not silently inferred; they are withheld and exposed as needs_review.

## Acceptance

- Export import preserves message text, order, timestamp, sender label, attachment metadata and source provenance.
- Multiple links remain associated with one source message and ordered deterministically.
- Re-import/retry is idempotent and partially failed imports can resume safely.
- Archive and file handling reject hostile, malformed, oversized and resource-exhausting inputs.
- Capture is visible before acquisition or AI processing begins.
- Source timestamps, not ingestion timestamps, drive chronological Wall/List ordering.
- Supported media previews and official embeds use the existing safe asset/provider boundaries.
- AI plans are structured, schema-validated, permission-limited, idempotent and evidence-linked.
- AI failure never loses source data or blocks capture.
- No unsupported WhatsApp access, arbitrary platform downloads, prompt-driven tool creation or external side effects are possible.
- API, processor and browser tests use sanitized fixtures and record evidence against the exact tested revision.

## Research references

- WhatsApp Help Center — [How to export your chat history](https://faq.whatsapp.com/1180414079177245/): export with or without media; included media is attached through the share flow; exported text is not a restorable chat backup.
- Meta — [WhatsApp Business Platform Groups API](https://developers.facebook.com/docs/whatsapp/cloud-api/groups/): optional feature with documented eligibility and group constraints; not a general personal-group history API.
- Meta — [oEmbed Post](https://developers.facebook.com/docs/graph-api/reference/oembed-post/): tokenless public Meta oEmbed access announced for June 15, 2026; endpoint quota and deprecated fields must be respected.
- Google — [YouTube API Services Developer Policies](https://developers.google.com/youtube/terms/developer-policies): restrictions on copying audiovisual content and API metadata.
- Ollama — [API structured outputs](https://github.com/ollama/ollama/blob/main/docs/api.md): JSON Schema through the format parameter.
- yauzl — [npm package and design principles](https://www.npmjs.com/package/yauzl): asynchronous ZIP entry streaming, filename validation, MIT licence.
- Existing repo decisions: ADR 0004, 0007, 0008, 0011, 0015 and the in-flight media ADR in #47.
