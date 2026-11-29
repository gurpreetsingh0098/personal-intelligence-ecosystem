# Development roadmap

## Phase 0 — Repository and architecture foundation

- [x] Create initial repository scaffold.
- [x] Document product principles and system boundaries.
- [x] Add local infrastructure template.
- [ ] Confirm final brand and repository visibility.
- [ ] Establish migration strategy and database access layer.
- [ ] Add CI, formatting, linting and test conventions after dependency lockfiles are generated.
- [ ] Add local secret/configuration validation and setup verification.

## Phase 1 — Capture and library vertical slice

- [ ] Implement capture API and idempotency.
- [ ] Create MariaDB schema and migration runner.
- [ ] Build inbox and content detail UI.
- [ ] Implement local asset storage and checksum verification.
- [ ] Add general web-page metadata extraction.
- [ ] Add one video source adapter (YouTube, subject to access and platform rules).
- [ ] Add a durable job lifecycle and processing progress UI.
- [ ] Implement basic full-text search, tags and collections.
- [ ] Add a grounded chat flow over one content item.

**Acceptance:** capture a URL, preserve its source and accessible assets locally, inspect processing stages, search it, and ask questions with citations to source evidence.

## Phase 2 — Multimodal understanding

- [ ] Add transcription and timestamped segments.
- [ ] Add image OCR and vision analysis.
- [ ] Add video frame sampling and frame-to-transcript alignment.
- [ ] Add document parsing.
- [ ] Add classification and structured extraction schemas.
- [ ] Add provenance, review and reprocessing controls.
- [ ] Add embeddings and hybrid retrieval with Qdrant.

## Phase 3 — Capture integrations and general knowledge

- [ ] Telegram capture bot.
- [ ] Discord bot for explicitly authorized servers/channels.
- [ ] WhatsApp share-to-capture and supported exports.
- [ ] Browser extension / share target.
- [ ] Additional platform adapters based on official API access and permitted acquisition methods.
- [ ] Cross-content concept and project relationships.

## Phase 4 — Specialized workspaces

- [ ] UI/UX design analysis and token extraction.
- [ ] Screenshot-to-interface generation and live preview sandbox.
- [ ] Design principles with source timestamps and evidence.
- [ ] Media title recognition and independent watchlists.
- [ ] Radarr/Sonarr integrations with approval gates.
- [ ] Research workspace and comparison tools.

## Phase 5 — Trading Intelligence Lab

- [ ] Versioned strategy specification schema.
- [ ] Evidence-linked strategy extraction.
- [ ] Reusable context/setup/confirmation/entry/risk/exit module contracts.
- [ ] Visual strategy composer.
- [ ] Deterministic signal evaluation and backtest interface.
- [ ] MQL4/MQL5 export and generated-code validation.
- [ ] Performance comparison and strategy version history.

No extracted strategy may be represented as validated or enabled for live trading without explicit review and independent testing.

## Phase 6 — Agents and controlled automation

- [ ] Versioned skills and evaluation fixtures.
- [ ] Agent registry, tool permissions and scoped memory.
- [ ] Workflow orchestration and scheduled triggers.
- [ ] Review queue and approval policy engine.
- [ ] Execution audit trail and replayable runs.
- [ ] Optional model fine-tuning only after high-quality reviewed examples exist.

## Delivery rule

Complete vertical slices. Do not build every connector before the first end-to-end capture path works. Each phase should deliver tested behavior and documented limitations.
