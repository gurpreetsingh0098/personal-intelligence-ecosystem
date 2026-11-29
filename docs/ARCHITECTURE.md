# Architecture

## Goals

Build a local-first system that accepts links/files/messages from multiple sources, preserves source material, extracts structured knowledge, relates it to projects and concepts, and supports controlled AI-assisted actions.

## Architectural shape

Start with a modular monolith and independently deployable processing service:

- **Web:** presentation layer only; no direct database or connector credentials.
- **API:** application boundary and owner of durable business state.
- **Contracts:** versioned schemas for requests, events and jobs.
- **Processor:** isolated Python runtime for media and model-heavy operations.
- **MariaDB:** source of truth for content metadata, permissions, relationships, jobs and audit history.
- **Local filesystem:** original and derived binary assets, addressed by stable asset IDs.
- **Redis:** transient job coordination, not the system of record.
- **Qdrant:** rebuildable semantic index; never the only copy of knowledge.
- **Ollama:** optional local inference provider behind a model-provider interface.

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

A connector translates a platform's authorized API/export/capture mechanism into the canonical capture contract. It reports its capabilities and limitations. It does not own the content database or AI interpretation.

### Acquisition adapters

Adapters resolve and retrieve platform content where legally and technically accessible. They must be isolated from internal networks and revalidate redirect destinations. A failed fetch must not discard the submitted URL or original message context.

### Processing jobs

Jobs carry IDs, versioned payloads and asset references. Avoid passing large binary payloads through Redis or application APIs. Jobs must be observable, retry-safe and idempotent where possible.

### AI providers

Model calls go through provider interfaces. Store model/provider, model version, prompt/skill version, schema version and output status with each extraction. Cloud inference must be opt-in and disclose data egress.

### Domain workspaces

- **Design:** screenshot interpretation, design tokens, component trees and code generation.
- **Trading:** rule extraction, strategy modules, validation, backtesting and code export.
- **Media:** title identification, watchlists and controlled Radarr/Sonarr actions.
- **Research:** source-backed notes, concepts and comparisons.

Domain workspaces reuse content, assets, search and chat, but domain-specific logic stays in its own module.

## First-release non-goals

- Microservices for every connector or domain.
- Fine-tuning foundation models.
- Autonomous execution of trades.
- Unrestricted scraping or bypassing platform access controls.
- Multi-tenant hosted SaaS architecture.
- Building a custom workflow engine before core user journeys are proven.

## Evolution criteria

Extract a new deployable service only when there is evidence of independent scaling needs, a different security boundary, a distinct runtime requirement, or a team/ownership boundary. Prefer module boundaries and contracts before service boundaries.
