# ADR 0017: WhatsApp export-first capture and constrained local AI actions

- **Status:** Accepted as the default architecture for the WhatsApp-first library milestone
- **Date:** 2026-12-07
- **Related:** #52, #53, #54, #55; parent visual library #38; ADR 0004, 0007, 0008, 0011

## Context

PIE's next product goal is to turn WhatsApp group messages containing links, attachments and optional instructions into an organized local content library. The product needs source context and message chronology, not only a collection of URLs. The import path must be safe, maintainable, available without external account credentials, and compatible with local-first data ownership.

A user-exported chat is supported by WhatsApp's built-in Export chat action, with or without media. WhatsApp's Help Center notes that included media is sent as attachments and that an exported text file is not a restorable WhatsApp backup. The official WhatsApp Business Groups API is a separate business capability with eligibility and group-creation constraints; it is not a general API for reading arbitrary existing personal groups.

## Decision

### WhatsApp access

- **ADOPT:** user-initiated chat export import as the initial history source. Support sanitized text-export variants and optional included media.
- **DEFER:** a local PWA/share target and explicit forward-to-business inbox as optional continuous intake after archive import works.
- **CONDITIONAL:** official WhatsApp Business Groups API only if the user's account is eligible and the group is created/managed within the documented API contract.
- **REJECT:** Baileys, whatsapp-web.js, reverse-engineered WhatsApp Web sessions, QR/session automation, local database scraping and private endpoints as the default integration. The account/terms risk and fragile undocumented protocol outweigh the convenience.

### Canonical message and content model

- A source message is a first-class provenance envelope with its original timestamp, original display order, display-only sender label, raw text and relationships to ordered child links and attachments.
- Keep source_message_at separate from ingested_at. Use source time for timeline order and preserve the raw timestamp/parse uncertainty when timezone is unknown.
- One message may have multiple links and attachments. Preserve a stable ordered message-to-content relation; child content items remain independently searchable and openable.
- Continue using MariaDB/Kysely, content_items, source_records and the existing content-addressed AssetStore. Add import/message tables only where required for durable envelopes and ordered relations.
- Keep physical asset identity independent of client filenames, platform URLs and provider IDs.

### Import identity and idempotency

- Keep `source_sha256` as the checksum of the exact uploaded archive bytes; it proves byte integrity but is not a conversation identity.
- Define a conversation-scoped import identity as SHA-256 of the raw source checksum, a delimiter, and the parser-derived conversation label (empty when no label is available). The label comes from the sanitized plain-text filename or the selected text member inside the ZIP, never from a storage path.
- Identical bytes with different conversation labels are distinct source conversations and must create separate import batches, source-message envelopes and source-record identities. Identical bytes with the same label remain idempotent, including when a retry uses a new request key.
- Migration `012_whatsapp_conversation_identity.ts` backfills identities for existing batches and updates dependent request/source-record identities without changing the raw checksum or physical asset keys.
- The downgrade checks for repeated raw checksums before restoring the legacy unique index. It refuses the downgrade without modifying data when that would collapse conversations.

### Archive processing

- Use a streaming ZIP reader behind a first-party adapter. Current candidate: yauzl 3.4.0 and @types/yauzl 3.4.0 (both MIT according to npm metadata); pin exact versions after implementation-time source, transitive dependency and security review.
- Use a staged, bounded import with archive validation, preview, explicit commit and idempotent retries.
- When a share flow supplies a text export and media as separate files, the browser may bundle the exact selected bytes locally into a standard ZIP using pinned `fflate@0.8.3` (MIT). Use store-only ZIP mode for already-compressed media, enforce count/name/byte limits before bundling, then send the result through the existing preview and commit endpoints. Browser packaging performs no network access.
- Never derive storage paths from archive filenames. Reject path traversal, absolute paths, symlinks, duplicate conflicting paths, malformed names and resource-exhausting archives.
- Preserve exact message text, original time string and uncertain attachment relationships. Preview uncertainty; do not silently guess.

### Platform acquisition

- Use the existing SSRF-restricted Trafilatura service for eligible public webpage text.
- Use the official Meta oEmbed/embed mechanism for eligible public Instagram/Threads posts, within current quotas and field behavior. External embed markup stays isolated from the main React DOM.
- Use the official YouTube embedded player. Do not copy/download/cache YouTube audiovisual content without prior written approval.
- Unsupported/private/unavailable sources remain link-only or fallback cards. No generic scraper or downloader is introduced.

### AI and actions

- Use the existing optional local Ollama runtime by default; do not add cloud inference by default.
- Use JSON-Schema structured output, validated again through existing Zod contracts.
- Use a small first-party action allowlist and deterministic executor; do not add a broad agent-orchestration dependency.
- Automatically perform only reversible, local-library actions such as summarization, key-point extraction, classification, bounded tagging, collection membership and source-linked note creation. Public text acquisition must go through ADR 0011.
- Treat all source and model content as untrusted data. Model output cannot change permissions, introduce tools, select arbitrary IDs or provide executable code.
- All outputs are separate, replaceable derivations with provider/model/prompt/schema/policy versions and source evidence. Local model unavailability never blocks source capture.
- External actions, shell/process use, arbitrary filesystem access, publishing, messaging, trading, account changes and irreversible deletion are outside this milestone.

### Queue and processing state

- Reuse #39's durable MariaDB job/event model and the existing JobQueue seam.
- Do not activate BullMQ/Valkey workers until the actual local validation gate in ADR 0004 is completed. Do not treat a synchronous job or a deferred action as live background processing.

## Alternatives rejected

1. **Unofficial WhatsApp Web client as primary connector:** rejected due to protocol/Terms/account risk and the broad credentials/session trust surface.
2. **Official Business Groups API as the only connector:** rejected as baseline because eligibility and group-creation constraints do not satisfy arbitrary existing personal group history.
3. **Cloud model as default:** rejected because it sends private conversation content off-device and is unnecessary for the first local action-plan workflow.
4. **Generic multi-agent framework:** rejected for the first slice because a finite allowlist plus a deterministic executor fits the known workflow with less complexity and fewer permissions.
5. **Second media store or gallery:** rejected because existing content/source/assets and #38/#42 already provide the correct seams.

## Consequences

- A user must export/import the initial group history; it will not silently sync in the background.
- Exported media availability is limited to what WhatsApp includes/provides in that export.
- Continuous capture remains optional and limited to explicit share/forward or eligible official business integration.
- Some social content can be shown only through official embeds or source links, not copied files.
- AI is useful without becoming a general-purpose agent: capture is durable first, model output is schema checked, and only reversible local actions run automatically.
- If later requirements justify a more capable agent runtime, evaluate it separately against a concrete capability gap and the existing policy model.

## References

- WhatsApp Help Center: https://faq.whatsapp.com/1180414079177245/
- Meta WhatsApp Business Groups API: https://developers.facebook.com/docs/whatsapp/cloud-api/groups/
- Meta oEmbed Post: https://developers.facebook.com/docs/graph-api/reference/oembed-post/
- YouTube API Services Developer Policies: https://developers.google.com/youtube/terms/developer-policies
- Ollama API structured outputs: https://github.com/ollama/ollama/blob/main/docs/api.md
- yauzl: https://www.npmjs.com/package/yauzl
- @types/yauzl: https://www.npmjs.com/package/@types/yauzl
