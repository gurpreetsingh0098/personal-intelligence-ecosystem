# Docker-first Runtime Implementation Plan

> **For agentic workers:** Execute the tasks in order on the feature branch. Steps use checkbox syntax for tracking.

**Goal:** Build and smoke-test a portable Docker Compose runtime for the existing app on Windows Docker Desktop and Linux hosts.

**Architecture:** One Compose project builds a static-web/Nginx entrypoint, the existing Node API, the existing Python processor and MariaDB. A one-shot migration job gates API startup; named volumes preserve DB and asset data. Valkey and Ollama stay optional until their application integrations exist.

**Tech Stack:** Docker Compose v2, Node 24, Nginx 1.31.10, Python 3.13, MariaDB 11.8.10, Valkey 8.1.12.

**Spec:** [ADR 0009](../decisions/0009-docker-first-runtime.md)

## Global Constraints

- Keep the system a single-node modular monolith; do not add Kubernetes or new runtime dependencies.
- Preserve existing MariaDB and optional Valkey/Ollama volume names.
- Do not copy host assets automatically, remove volumes or enable asset deletion.
- Bind the published application port to loopback by default.
- Do not represent authentication, queue processing, model inference or processor workloads as implemented.
- Keep the Windows/Docker Desktop asset durability matrix open until run on the target machine.

## Review Focus

- Existing database volume: the new stack must reference the exact previous MariaDB volume name.
- Migration failure: API/web must not become available before successful schema migrations and API readiness.
- Large file uploads: reverse proxy must stream requests and allow the API's configurable upload limit (512 MiB by default, 5 GiB maximum).
- Non-root/read-only runtime: Nginx, Node and Python must have only the writable paths they need.
- Exposure: no database, API, processor or Valkey host port; web defaults to loopback only.

---

### Task 1: Build the application images

**Files:**
- Create: `apps/api/Dockerfile`
- Create: `apps/web/Dockerfile`
- Create: `apps/web/nginx.conf`
- Create: `services/processor/Dockerfile`
- Create: `.dockerignore`

- [ ] API multi-stage build: compile with locked workspace dependencies, then install API production dependencies only.
- [ ] Web build: compile the Vite application and copy static assets into the official unprivileged Nginx runtime.
- [ ] Nginx: serve SPA routes, proxy same-origin API/health requests, and disable proxy request buffering for streaming uploads.
- [ ] Processor: install the existing FastAPI package and run it as a non-root user.
- [ ] Exclude local credentials, generated output, host data and node_modules from Docker build contexts.

### Task 2: Compose deployment and persistence

**Files:**
- Create: `compose.yaml`
- Modify: `infra/.env.example`

- [ ] Define MariaDB, one-shot migration, API, processor, web, and optional Valkey/Ollama services.
- [ ] Gate API startup on MariaDB health and successful migration; gate web startup on API health.
- [ ] Keep DB/assets and optional service data in named volumes; retain legacy DB volume names.
- [ ] Publish only the web port, on 127.0.0.1 by default; keep backend containers on a private network.

### Task 3: Documentation and architecture record

**Files:**
- Create: `docs/decisions/0009-docker-first-runtime.md`
- Create: `docs/superpowers/plans/2026-11-30-docker-first-runtime.md`
- Modify: `README.md`
- Modify: `docs/ROADMAP.md`
- Modify: `docs/ARCHITECTURE.md`

- [ ] Document deployment, host-native development, old-volume reuse, asset-volume migration and private-network requirements.
- [ ] Record adopted official images, versions, rejected extra runtime dependencies and outstanding durability checks.
- [ ] Keep the Docker Desktop durability matrix and backups/restore drills explicitly open.

### Task 4: CI acceptance

**Files:**
- Modify: `.github/workflows/ci.yml`

- [ ] Validate root Compose configuration.
- [ ] Build default application images on a GitHub-hosted Linux runner.
- [ ] Start the stack and wait for all health-gated services and migrations.
- [ ] Smoke-test the static web entrypoint and proxied API liveness/readiness endpoints.
- [ ] Print service logs on failure and clean up only the disposable CI runner's containers/volumes.

**Completion checks:** all existing CI jobs remain green; the new Compose job builds images, starts MariaDB/API/web/processor, completes migrations, and verifies HTTP endpoints. Manual Windows Docker Desktop/NAS durability remains a user-machine acceptance step.
