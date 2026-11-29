# Open-source landscape evaluation

**Evaluation date:** 2026-11-29  
**Scope:** First-pass evaluation for a private, local-first desktop/self-hosted application.  
**Important:** This is an engineering assessment, not legal advice or a guarantee of compatibility. Verify the exact artefact, version, dependencies, model weights and licence again when implementation begins.

## Executive decisions

| Capability | Candidate / existing project | Decision | Reason |
|---|---|---|---|
| Relational and vector storage | MariaDB Community 11.8 LTS | ADOPT | Native vector datatype and HNSW-based vector index are generally available in the 11.8 LTS line. It removes a mandatory separate vector database for the first release. |
| Queue datastore | Valkey 8.1.12 | ADOPT | Redis-protocol-compatible datastore under BSD-3-Clause. Use instead of the generic Redis image. |
| Queue library | BullMQ | POC, preferred | MIT; TypeScript and Python SDKs; Valkey is a supported backend; retries, concurrency, scheduling, cancellation and flow dependencies. Validate its worker model and restart behaviour locally before adding dependencies. |
| Video acquisition | yt-dlp | ADOPT behind adapter, after POC | Broad extractor coverage and Unlicense source/package. Use the Python package/source distribution, not PyInstaller-bundled executables without reviewing their GPLv3+ licensing. |
| Speech transcription | faster-whisper | ADOPT after POC | MIT implementation using CTranslate2; evaluate speed, language accuracy, timestamps and VRAM use on representative recordings. |
| Document understanding | Docling | POC, preferred | MIT; strong layout-aware document parsing. Compare with MarkItDown and Unstructured on the documents we actually save. |
| OCR | PaddleOCR / Tesseract | POC | PaddleOCR is Apache-2.0; Tesseract is Apache-2.0. Benchmark screenshots, diagrams, subtitles and low-resolution social media images before selecting a default. |
| Screenshot-to-interface | screenshot-to-code | POC | MIT; existing screenshot/mockup-to-frontend generation can accelerate the Design Studio. Assess output quality, provider requirements and sandbox safety. |
| Local model runtime | Ollama | ADOPT as optional provider | MIT runtime with a local HTTP API. Model weights and model-specific terms must be assessed separately. |
| Image/gallery acquisition | gallery-dl | CONDITIONAL | GPL-2.0-only. Keep out of the default application bundle until distribution/licence implications and platform access rules are reviewed. |
| External vector store | Qdrant | DEFER | Apache-2.0 and capable, but MariaDB 11.8 has native vectors. Add Qdrant only if measurable retrieval, filtering, multi-vector or scaling requirements justify the extra service. |
| Trading backtesting | QuantConnect LEAN | POC as optional adapter | Apache-2.0. Valuable for a separate research/backtest integration; it does not replace our own composable strategy schema or MT4/MQL execution model. |
| Telegram connector | grammY | ADOPT when Telegram integration starts | MIT TypeScript bot framework; wrap behind our connector contract. |
| Discord connector | discord.js | ADOPT when Discord integration starts | Apache-2.0; use only in servers/channels where the bot is authorized and has the required intents. |
| Browser extension | WXT | POC | MIT cross-browser extension framework. Evaluate when capture/share integration is implemented. |
| Knowledge workflow reference | Memex | REFERENCE, do not adopt as the application base | MIT and unusually close to our use case, but its current data/acquisition model does not provide the durable original-media/evidence pipeline required here. |
| General RAG framework | Haystack / LlamaIndex | DEFER | Both are mature options (Apache-2.0 / MIT respectively), but first implement retrieval over our canonical content and provenance contracts. Avoid adopting both or outsourcing the data model. |
| Complete knowledge apps | AnythingLLM / RAGFlow | REJECT as product foundation | They overlap with the application UI, storage, retrieval and agent surface we intend to own. Reuse focused components only after separate evaluation. |
| Full chat UI | Open WebUI | REJECT for embedding without a separate licence review | Its additional branding requirements make it a poor default for embedding/white-labelling. |

## Current infrastructure decision

### MariaDB instead of MariaDB + mandatory Qdrant

The existing scaffold used MariaDB 11.4 plus a Qdrant container. MariaDB Community 11.8 makes its native VECTOR type and VECTOR INDEX generally available in an LTS release. The initial implementation uses a modified HNSW algorithm and supports Euclidean and cosine distance.

The first release will therefore keep content metadata and initial embeddings in MariaDB 11.8.10. This reduces the mandatory service count and keeps item metadata, permissions and semantic vectors close together.

Known constraints must shape the schema and queries:

- Vector indexes are dimension-specific.
- An indexed vector column requires a fixed dimension and NOT NULL values.
- Only one vector index is allowed per table.
- The index is built for either cosine or Euclidean distance; query using the matching distance function.
- The optimizer needs the vector-distance ORDER BY in ascending order with LIMIT in the indexed query shape. Wrapping the distance or using a range predicate incorrectly can result in a table scan.

Use separate embedding tables for incompatible model/dimension spaces. Add Qdrant later only if a representative benchmark demonstrates a material advantage or the schema limitations become impractical.

References:
- MariaDB vector overview: https://mariadb.com/docs/server/reference/sql-structure/vectors/vector-overview
- MariaDB CREATE TABLE with vectors: https://mariadb.com/docs/server/reference/sql-structure/vectors/create-table-with-vectors
- MariaDB 11.8 release overview: https://mariadb.com/docs/release-notes/community-server/11.8/what-is-mariadb-118

### Valkey + BullMQ instead of an unspecified Redis service

The previous Compose file used redis:7-alpine, a floating major tag with a licensing history that is less straightforward for a project intended to remain freely reusable. Valkey is a Redis-compatible continuation under BSD-3-Clause. Pin Valkey 8.1.12 and use BullMQ as the preferred queue library candidate.

BullMQ documents Valkey as a compatible backend and provides TypeScript and Python SDKs. Its delivery semantics are at-least-once, so handlers must be idempotent and application-level durable job state must remain in MariaDB. The queue is coordination, not our source of truth.

References:
- Valkey project and licence: https://github.com/valkey-io/valkey
- Valkey 8.1.12 release: https://valkey.io/download/releases/v8-1-12/
- BullMQ architecture and supported datastores: https://docs.bullmq.io/

## Feature-by-feature findings

### Media acquisition and preservation

**yt-dlp — ADOPT behind an adapter after a proof of concept.**

Use the maintained Python package/source distribution in an isolated worker. The yt-dlp project states that the source distribution and PyPI package contain Unlicense code, while PyInstaller-bundled executables include GPLv3+ components. Do not treat every downloadable binary as having the same licence. Preserve original URLs and metadata, validate redirects/SSRF, cap size and duration, and respect source permissions and access controls.

Repository: https://github.com/yt-dlp/yt-dlp  
Licence notes: https://github.com/yt-dlp/yt-dlp#license

**gallery-dl — CONDITIONAL.**

It supports image/gallery sites, but its GPL-2.0-only licence needs separate review if we ever bundle or redistribute the executable. It is not part of the initial default stack. Prefer official APIs and user-assisted capture where appropriate.

Repository: https://github.com/mikf/gallery-dl

**FFmpeg — reuse the system tool, do not reimplement codecs.**

Use FFmpeg for audio extraction, keyframe sampling and format conversion. Review the exact binary build and enabled codec libraries because FFmpeg build configurations can have different LGPL/GPL obligations. Do not silently ship a binary of unknown provenance.

### Transcription, OCR and documents

**faster-whisper — preferred transcription engine.**

Evaluate local timestamped output, language identification, accuracy and VRAM/CPU fallback. Pin package and model versions after the proof of concept. CTranslate2, CUDA/cuDNN and model artefacts have their own supply-chain/licence considerations.

Repository: https://github.com/SYSTRAN/faster-whisper

**PaddleOCR versus Tesseract — benchmark, not a blind replacement.**

PaddleOCR offers multilingual OCR and document layout capabilities, while Tesseract is a mature, lightweight OCR engine. Test both using our actual UI screenshots, social-media text, diagrams and video frames. Keep the OCR interface provider-neutral so we can use different engines per job type.

Repositories:
- https://github.com/PaddlePaddle/PaddleOCR
- https://github.com/tesseract-ocr/tesseract

**Docling versus MarkItDown/Unstructured — benchmark.**

Docling is the preferred proof-of-concept for complex PDFs, tables, reading order and Office files. MarkItDown is a lighter conversion candidate. Unstructured remains an alternative for pipelines requiring a broader set of partitioning connectors. Avoid installing all three by default.

Repositories:
- https://github.com/docling-project/docling
- https://github.com/microsoft/markitdown
- https://github.com/Unstructured-IO/unstructured

### UI/UX design intelligence

**screenshot-to-code — proof of concept.**

It can accelerate screenshot-to-frontend generation, but the result must be treated as a draft. Our product still needs its own design-reference model, component library integration, code workspace, visual regression and isolated preview sandbox. Confirm which providers it supports and whether local models can meet quality requirements before adopting it.

Repository: https://github.com/abi/screenshot-to-code

### Trading intelligence

**LEAN — optional backtesting integration only.**

LEAN can be evaluated as a standalone backtest adapter. It does not replace our domain-specific strategy schema, composable modules or MQL4/MQL5 output. Strategy composition and validation contracts remain first-party because they are core product differentiation. Do not fork LEAN just to model our strategy format.

Repository: https://github.com/QuantConnect/Lean

### Connectors and media integrations

Use established frameworks rather than hand-rolling protocol clients:

- Telegram: grammY — https://github.com/grammyjs/grammY
- Discord: discord.js — https://github.com/discordjs/discord.js
- Browser extension: WXT — https://github.com/wxt-dev/wxt
- Radarr and Sonarr: integrate their supported APIs; do not reimplement their media library managers.

WhatsApp personal-chat reading is not an unrestricted API capability. Start with share-to-capture, supported exports and authorized Business Cloud API workflows.

### Whole-application reuse candidates

**Memex (MIT) — reference implementation, not the product base.**

Repository: https://github.com/jagdeepvirdi/memex

It is the closest reviewed end-to-end personal knowledge app: capture, AI categorization, RAG chat, connected entities and a mobile/PWA experience. Its current scope and source structure are not a direct fit for our asset-first requirements. In particular, the inspected ingestion path processes uploads in memory/temp files and the generic web reader uses an external Jina service. It should inform UX and workflow decisions; do not import the full application or its database model without a separate integration/maintenance decision.

**AnythingLLM and RAGFlow — do not embed as our product shell.**

They are capable complete products, but importing their full application layer would duplicate our UI, knowledge model and agent experience. Evaluate only focused integrations if a concrete requirement appears.

Repositories:
- https://github.com/Mintplex-Labs/anything-llm
- https://github.com/infiniflow/ragflow

## What is approved now versus still pending

Approved infrastructure decisions:
- MariaDB Community 11.8.10 LTS for relational data and the first vector-search implementation.
- Valkey 8.1.12 as the queue datastore.
- Ollama as an optional inference provider; model weights are reviewed separately.

Preferred implementation candidates, not yet installed:
- BullMQ for job queues.
- yt-dlp through its Python package/source distribution for permitted media acquisition.
- faster-whisper for transcription.
- Docling for document parsing.
- PaddleOCR/Tesseract selected only after benchmark.

Proof-of-concept candidates:
- screenshot-to-code.
- LEAN as a backtest adapter.
- grammY, discord.js and WXT when connector development begins.
- Haystack versus LlamaIndex if a separate retrieval orchestration framework becomes necessary.

Deferred or conditional:
- Qdrant if MariaDB vector search is insufficient.
- gallery-dl pending licensing/distribution review.
- Any model weights, FFmpeg binary builds or downloaded executables without an individual supply-chain/licence check.

No third-party application, model or package is considered fully integrated merely because it appears in this document.

## Proof-of-concept acceptance criteria

Before production adoption, record:

1. Exact release, commit and artefact used.
2. Licence of source, binary distribution, transitive dependencies and model weights.
3. Windows/Docker compatibility.
4. Quality on representative inputs from our own use cases.
5. Runtime, throughput, CPU/GPU memory and storage.
6. Failure, cancellation, retry and recovery behaviour.
7. Security boundaries and network access requirements.
8. Clear adapter/interface and replacement path.
