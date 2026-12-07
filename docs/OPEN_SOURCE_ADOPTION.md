# Open-source adoption policy

## Purpose

We are building a differentiated personal intelligence product, not a replacement for every capable tool in the ecosystem. Before implementing a capability ourselves, we must investigate whether a reliable existing project already provides it.

The default order of preference is:

1. **Reuse** an existing project as a dependency, tool or standalone service.
2. **Integrate and extend** it through adapters, plugins or a maintained fork when necessary.
3. **Build** the missing capability ourselves only when reuse is unsuitable.

This applies to application features, media processing, AI inference, search, document handling, connectors, developer tooling and infrastructure.

For coding-agent skills, specialist reviewers, visual-design workflows and developer tools, use the curated [Development Toolkit](DEVELOPMENT_TOOLKIT.md). It records task triggers, license notes, adoption status and project-specific caveats. The [Browser QA guide](BROWSER_QA.md) defines the local Playwright CLI setup, responsive inspection workflow and planned automated test integration. Listing a project means consider it for a relevant task; it does not approve automatic installation or execution.


## Project licensing

The project-owned source code and documentation are released under the MIT License; see the repository [LICENSE](../LICENSE). This does not change the licenses or terms of third-party dependencies, containers, models/weights, datasets, media, codecs, websites or external services. Preserve upstream notices and verify redistribution rights for every separately supplied artifact.

## Required evaluation before implementation

For every material feature or infrastructure choice:

1. Search GitHub and relevant package registries using the feature's functional requirements, not only its proposed implementation name.
2. Inspect the candidate's source, documentation, releases, issue activity, security posture and dependency health.
3. Verify the exact licence from the repository's licence file and any applicable model, dataset, codec or service terms. A public repository is not automatically free for every use.
4. Assess whether its licence permits our intended private use, modification, distribution and any future commercial distribution. Escalate unclear or reciprocal/source-available terms for review; do not assume compatibility.
5. Run a small proof of concept when functionality, compatibility, performance or maintenance risk is material.
6. Compare the candidate with at least one alternative for foundational or high-risk components where practical.
7. Record the outcome and evidence in the feature issue, implementation plan or an ADR before custom implementation begins.

A quick check may be sufficient for a small, low-risk dependency. Foundational, security-sensitive, externally exposed or hard-to-replace components require a deeper assessment.

## Evaluation criteria

Score candidates against the requirements relevant to the feature:

| Dimension | Questions |
|---|---|
| Functional fit | Does it cover the actual user journey, including edge cases? |
| Licence and usage rights | Is the licence clear and suitable for our intended use and distribution model? |
| Maintenance | Is the project active, released, documented and responsive to serious issues? Is it archived? |
| Security | Are vulnerabilities, dependency updates, sandboxing and secrets handled responsibly? |
| Integration | Can we use a stable API, library, CLI or service boundary without coupling our core model to it? |
| Performance | Does it meet latency, throughput, memory, GPU and storage constraints on our target hardware? |
| Reliability | Does it handle failures, retries, cancellation, resumability and large inputs? |
| Portability | Does it work in our Windows/Docker local-first environment? |
| Data ownership | Can we retain local originals, export our data and avoid unwanted external data egress? |
| Total cost | What are the operational, GPU, storage, licence and ongoing maintenance costs? |

Stars and download counts are discovery signals only. They do not establish quality, security or suitability.

## Adoption outcomes

Every evaluation must end with one of these decisions:

- **ADOPT:** Use the project substantially as-is, pinned to a verified release or commit.
- **WRAP:** Integrate it behind a first-party interface or adapter.
- **EXTEND:** Add a plugin or small maintained patch while preserving upstream compatibility.
- **FORK:** Maintain a separate fork only when essential changes cannot be contributed or integrated cleanly. Document divergence and an upstream/rebase plan.
- **BUILD:** Implement our own capability because evaluated options fail material requirements.
- **REJECT:** Do not use the project; record the blocking reason.

Do not fork or copy a whole project merely to make a small integration change.

## Integration and supply-chain rules

- Keep third-party tools behind stable first-party interfaces; domain logic must not depend directly on a vendor's internal data structures.
- Prefer maintained releases and immutable version pins. Commit lockfiles for application dependencies.
- Track direct and transitive dependencies and generate an SBOM for distributable builds when the release pipeline is established.
- Review container images, base-image provenance, model weights and downloaded binaries separately from source-code licences.
- Do not run opaque install scripts or privileged containers without reviewing what they do.
- Run external parsers, media tools and untrusted code with least privilege, bounded resources and no unnecessary network access.
- Keep secrets out of command arguments, logs, source files and workflow payloads.
- Provide a replacement path for critical components where practical; preserve our own data model and export format.
- Do not embed a third-party product's UI/editor into our product without checking its licence and redistribution/white-labelling terms.

## Initial areas for reuse research

These are discovery candidates, not blanket approvals or commitments. Verify the current release, exact licence, security posture and suitability again when implementation begins.

| Capability | Initial candidate | Potential use |
|---|---|---|
| Video and supported media acquisition | [yt-dlp](https://github.com/yt-dlp/yt-dlp) | Extract permitted media and metadata through a controlled adapter |
| Image/gallery acquisition | [gallery-dl](https://github.com/mikf/gallery-dl) | Retrieve supported image/gallery content where permitted |
| Speech transcription | [faster-whisper](https://github.com/SYSTRAN/faster-whisper) | Local timestamped transcription |
| OCR and document vision | [PaddleOCR](https://github.com/PaddlePaddle/PaddleOCR) | OCR and layout/document extraction proof of concept |
| Embedded HTML metadata | [extruct](https://github.com/scrapinghub/extruct) | Evaluated for JSON-LD/Microdata extraction; reject for this narrow path because its latest listed PyPI release (0.18.0) is dated November 8, 2024 and the project is marked beta. Use a bounded standard-library JSON-LD subset for article authors only. |
| Vector retrieval | [Qdrant](https://github.com/qdrant/qdrant) | Local semantic index |
| Local model runtime | [Ollama](https://github.com/ollama/ollama) | Local inference provider |
| Media library management | [Radarr](https://github.com/Radarr/Radarr), [Sonarr](https://github.com/Sonarr/Sonarr) | Integrate their APIs instead of reimplementing media acquisition/management |

The list should grow as each feature is researched. A candidate being listed does not mean it is approved for production.

## When custom implementation is justified

Building in-house is appropriate when:

- No viable maintained project exists.
- Available projects cannot meet essential functional or UX requirements.
- Licence or usage restrictions conflict with the product's intended distribution.
- Security, privacy or local-first requirements cannot be met safely.
- Integration would create greater coupling or maintenance burden than a small focused implementation.
- The capability is core product differentiation, such as our canonical content model, provenance model, domain-specific strategy composition or cohesive user experience.

Even then, reuse smaller proven libraries and standards rather than writing foundational plumbing from scratch.

## Evaluation record template

For each significant decision, record:

- Feature and requirements.
- Search date and search terms.
- Candidate repositories and alternatives.
- Exact version/commit assessed.
- Licence and applicable third-party terms.
- Maintenance and security findings.
- Proof-of-concept results and hardware used.
- Decision: ADOPT / WRAP / EXTEND / FORK / BUILD / REJECT.
- Reason, known limitations and replacement plan.
- Owner and date for reassessment.

Revisit adopted dependencies when they become archived, materially change licence, accumulate unresolved security issues, stop supporting our target environment or are no longer fit for purpose.

## WhatsApp-first source import and local AI (reviewed 2026-12-07)

This selection supports the P0 workflow in [#52](https://github.com/gurpreetsingh0098/personal-intelligence-ecosystem/issues/52). It is an implementation guide, not permission to connect an account or download third-party media.

| Capability | Candidate / evidence | Decision |
|---|---|---|
| WhatsApp history | WhatsApp's built-in Export chat action emits text and optionally recent media as share attachments; its Help Center says the text export cannot be re-imported as a WhatsApp backup. | **ADOPT export-first import.** Build a deterministic parser for supported Android/iOS export fixtures. Keep archive import local and independent of WhatsApp credentials. |
| WhatsApp live capture | Official WhatsApp Business Platform webhooks and Groups API. The Groups API is a business feature with eligibility and group-management constraints, not a general personal-group history endpoint. | **DEFER / CONDITIONAL.** First use a local PWA/share target. Add a business webhook only for explicit 1:1 forwarding or an account/group that is genuinely eligible under the official API. |
| Unofficial WhatsApp clients | [Baileys](https://github.com/WhiskeySockets/Baileys), [whatsapp-web.js](https://github.com/pedroslopez/whatsapp-web.js). Upstream disclaimer for whatsapp-web.js says it is unofficial, reverse-engineered, and may violate WhatsApp terms or lead to account restrictions. | **REJECT as product integration.** Do not automate browser sessions, QR logins, cookies, private endpoints or local WhatsApp databases. |
| ZIP archive reader | [yauzl](https://github.com/thejoshwolfe/yauzl) 3.4.0, MIT; asynchronous ZIP entry APIs, central-directory parsing, bounded stream reading and filename validation. [@types/yauzl](https://github.com/DefinitelyTyped/DefinitelyTyped/tree/master/types/yauzl) 3.4.0, MIT. | **WRAP / POC then adopt.** Candidate for a streaming archive adapter. Pin exact versions only after checking upstream source, full dependency tree, current advisories and tests for path traversal, symlinks, bombs, inconsistent metadata and limits. Never assume the library's filename validation replaces our own limits. |
| Browser-side ZIP creation for separate WhatsApp media | [fflate](https://github.com/101arrowz/fflate) 0.8.3, MIT, zero runtime dependencies, built-in TypeScript declarations and browser/Node ZIP APIs. Its `zipSync`/`ZipPassThrough` APIs support uncompressed storage for already-compressed media; see [npm package](https://www.npmjs.com/package/fflate) and [0.8.3 release](https://github.com/101arrowz/fflate/releases/tag/v0.8.3). | **WRAP / ADOPT narrowly.** Use only in the browser to bundle one selected WhatsApp `.txt` and separately selected attachment files into a standard ZIP for the existing server preview/commit endpoints. Do not use it to inspect untrusted archives or replace server-side `yauzl`; keep all archive validation and resource limits on the server. Pin exact `0.8.3`. |
| Deterministic message parsing | Evaluated [`whatsapp-export-parser@0.2.0`](https://github.com/NeverFar-app/whatsapp-export-parser/tree/c5179a493ca5257e0d2b880e2eca56f0f261d8e4) (MIT, no runtime dependencies, one upstream commit dated 2026-08-12) and [`whatsapp-chat-parser@4.0.2`](https://github.com/Pustur/whatsapp-chat-parser/tree/57484d5a53cacff39083237825f8cf2df7501129) (MIT, established parser; current release commit dated 2024-09-21). The first handles more locales and bidi marks but normalizes times to UTC `Z` without a source timezone, strips control marks/NULs, and drops localized system/media-placeholder lines; its message model has no raw timestamp, attachment association, or source fingerprint. The second returns `Date`/author/message records and optional attachment metadata, but not the exact raw timestamp/local wall-clock uncertainty our source contract requires. | **BUILD narrowly.** Neither parser can satisfy exact raw-text/timestamp/provenance preservation as a drop-in without a lossy or invasive wrapper. Reuse the format research and synthetic test ideas, not their normalized message model. Keep the first-party parser small; do not add a chat ETL framework or dependency. |
| Local structured inference | Existing optional [Ollama](https://github.com/ollama/ollama) service. Its current API accepts JSON Schema in the structured-output format parameter. | **ADOPT existing runtime.** Use JSON-Schema constrained output plus Zod validation. Select a specific model only after a representative benchmark on the target PC. Do not install a second inference server or cloud SDK for this workflow. |
| AI orchestration | [Ruflo](https://github.com/ruvnet/ruflo), LangGraph, CrewAI, AutoGen and other general orchestration frameworks. | **REJECT for first release / keep Phase 6 evaluation.** Use a small first-party allowlisted action registry and deterministic executor. The initial workflow has known actions and a single local model; a broad orchestrator adds permissions and operational surface without solving a current gap. |
| Durable processing | Existing MariaDB processing-job/event model (#39), existing JobQueue interface, planned BullMQ + Valkey adapter (ADR 0004). | **REUSE.** Do not create a new job queue. Enable BullMQ/Valkey workers only after local Windows/Docker validation has actually passed. |
| Public webpage text | Existing restricted Trafilatura processor and ADR 0011 SSRF controls. | **REUSE.** Public text extraction must go through this adapter; no importer-side arbitrary fetch or browser scraping. |
| Instagram / Threads public previews | Official [Meta oEmbed Post](https://developers.facebook.com/docs/graph-api/reference/oembed-post/) and documented embed surface. Meta announced tokenless public oEmbed access effective June 15, 2026, capped at 1,000 requests per endpoint per hour without the previously approved access-token path; several legacy author/thumbnail fields have been deprecated. | **ADOPT official embed only.** Isolate provider markup, cache within policy, respect limits and use link-only fallbacks. Do not scrape media files or depend on deprecated thumbnail/author fields. |
| YouTube preview | Official [YouTube IFrame Player API](https://developers.google.com/youtube/iframe_api_reference) and [Developer Policies](https://developers.google.com/youtube/terms/developer-policies). Policy prohibits downloading/importing/backing up/caching/storing audiovisual copies without prior written approval. | **ADOPT official player only.** Preserve provider controls/branding. Do not use yt-dlp to mirror arbitrary links. |
| Visual library | Existing #38/#42 Visual Timeline, current React/Tailwind application and existing content/asset/source contracts. | **REUSE / EXTEND.** Do not build a second gallery, content model or UI framework. The Wall is Instagram-inspired in composition only; List remains available. |

### Implementation constraints

- Search/review exact package versions, licenses, transitive dependencies and security advisories immediately before adding dependencies; the versions above are the research snapshot, not an instruction to skip review.
- For the archive importer, process the central directory lazily, stream entries to bounded staging files, and enforce our own byte/count/time/path budgets. Reject absolute paths, traversal, symlinks, conflicting names and unsupported compression.
- For AI, validate structured output after generation; the model never supplies executable code, tool definitions, permissions or arbitrary target IDs. Keep evidence and derivation provenance in MariaDB.
- The export and model input stay local by default. No chat archive or private group message is sent to cloud extraction/inference.
- A user-supplied media file is still untrusted input and does not grant rights to republish or redistribute it. Local personal-library retention and preview must follow the user's rights and applicable provider terms.
- Reassess the decision if official APIs materially change, if ZIP fixtures show a safer simpler implementation, or if the first-party action registry becomes genuinely difficult to maintain.
