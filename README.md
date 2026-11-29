# Personal Intelligence Ecosystem

> Working repository name. The public product brand is intentionally undecided.

A local-first personal intelligence platform for capturing information from social platforms, messages, websites and files; understanding it with multimodal AI; connecting it to a durable knowledge base; and turning it into useful projects and controlled actions.

## Product principles

- **Local-first ownership:** original files and the primary knowledge store remain under the user's control.
- **One canonical content model:** all connectors map into a shared content and asset model.
- **Evidence before conclusions:** AI extractions retain source references, timestamps and confidence/uncertainty.
- **Separate capture, understanding and action:** acquisition must not imply permission to execute an action.
- **Modular domain workspaces:** design, trading, media and research share the same foundation without sharing domain-specific business logic.
- **Reuse before reinventing:** evaluate maintained open-source projects before implementing a feature ourselves.
- **Replaceable infrastructure:** integrations, models and processing services sit behind explicit contracts.
- **Safe by default:** treat external content as untrusted data, restrict network access and require approval for consequential actions.

## Initial architecture

| Area | Initial choice | Responsibility |
|---|---|---|
| Web application | React, TypeScript, Vite | Inbox, library, workspaces and review experience |
| Application API | Node.js, TypeScript, Express | Application use cases, auth boundary, persistence and orchestration |
| Shared contracts | TypeScript + Zod | Validated API and job payloads |
| Processing service | Python, FastAPI | Media, OCR, transcription, vision and document processing |
| Relational storage | MariaDB | Source of truth for content metadata, relationships and workflow state |
| Job queue | Redis | Asynchronous processing coordination |
| Vector retrieval | Qdrant | Embeddings and semantic retrieval |
| Local inference | Ollama (optional) | Local language and vision model runtime |
| Original assets | Local filesystem | Original media and derived artifacts, addressed by stable asset IDs |

This is a **modular monolith with separately deployable processing workers**, not a microservices-first system. The first release should keep the number of moving parts low.

## Repository layout

```text
apps/
  api/                 Node.js application API
  web/                 React web application
packages/
  contracts/           Shared schemas and API/job contracts
services/
  processor/           Python media and AI processing service
infra/
  docker-compose.yml   Local infrastructure dependencies
  .env.example         Local environment template
  mariadb/             Database initialization and migrations

docs/
  ARCHITECTURE.md
  DATA_MODEL.md
  OPEN_SOURCE_ADOPTION.md
  ROADMAP.md
  SECURITY.md
  decisions/           Architecture decision records
```

## Getting started

### Prerequisites

- Node.js 24 or a currently supported Node.js LTS release compatible with the project configuration.
- npm.
- Python 3.11+.
- Docker Desktop with Docker Compose.

### 1. Configure local infrastructure

```powershell
Copy-Item infra/.env.example infra/.env
```

Review `infra/.env`, then start the infrastructure:

```powershell
docker compose --env-file infra/.env -f infra/docker-compose.yml up -d
```

Ollama is optional and uses the `local-ai` Compose profile:

```powershell
docker compose --env-file infra/.env -f infra/docker-compose.yml --profile local-ai up -d
```

### 2. Install JavaScript dependencies

From the repository root:

```powershell
npm install
```

### 3. Start the web application and API

Open separate terminals:

```powershell
npm run dev:web
```

```powershell
npm run dev:api
```

The initial API exposes `/health/live` and `/health/ready`. The readiness endpoint currently checks configuration-level readiness only; database connectivity checks will be added with the persistence implementation.

### 4. Start the Python processing service

```powershell
cd services/processor
python -m venv .venv
.\\.venv\\Scripts\\Activate.ps1
python -m pip install -e ".[dev]"
uvicorn processor.main:app --reload --port 8100
```

### Local endpoints

| Service | URL |
|---|---|
| Web | http://127.0.0.1:5173 |
| API | http://127.0.0.1:3001 |
| Processor | http://127.0.0.1:8100 |
| MariaDB | 127.0.0.1:3307 |
| Redis | 127.0.0.1:6379 |
| Qdrant | http://127.0.0.1:6333 |
| Ollama (optional) | http://127.0.0.1:11434 |

## Documentation

- [Architecture](docs/ARCHITECTURE.md)
- [Data model](docs/DATA_MODEL.md)
- [Open-source adoption policy](docs/OPEN_SOURCE_ADOPTION.md)
- [Roadmap](docs/ROADMAP.md)
- [Security model](docs/SECURITY.md)
- [Architecture decisions](docs/decisions/)
- [Development rules](AGENTS.md)

## Development status

This repository is an architecture-first starter scaffold. It does not yet implement production ingestion, social-platform extraction, AI processing, semantic retrieval, chat, agents or domain workspaces. See [the roadmap](docs/ROADMAP.md) for planned delivery.

## Brand status

The repository uses a neutral technical name until product naming and trademark/domain clearance are complete. Do not introduce a provisional brand into package names, database identifiers or stable APIs.
