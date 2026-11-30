# ADR 0009: Portable Docker-first application runtime

- **Status:** Accepted
- **Date:** 2026-11-30
- **Scope:** Deploy the current working application as one Compose-managed stack on Windows Docker Desktop and Linux hosts/NAS devices.

## Context

The repository has an infrastructure-only Compose file, but the web UI, API and Python processor must otherwise be installed and launched directly on the host. The API writes content-addressed assets to the local filesystem and coordinates publication with MariaDB named locks. A deployment must keep the asset root and MariaDB reference database together, preserve existing database volumes, and use filesystem semantics that can be validated on the target Docker runtime.

The current application is not ready for unauthenticated internet exposure. It has no complete authentication or authorization boundary. Valkey/BullMQ and Ollama are proof-of-concept or provider infrastructure only; queue handlers, model integrations and processor workloads are not yet implemented.

## Open-source and image evaluation

Search date: 2026-11-30.

| Candidate | Evidence / fit | Decision |
|---|---|---|
| Docker Compose v2 | Maintained first-party Docker orchestration; supports health-based startup ordering and one-shot dependencies that must complete successfully. | **ADOPT** for single-host orchestration; no Kubernetes layer is justified. |
| Official Node.js image | Runs the existing TypeScript API and builds the React/Vite app with the repository's npm lockfile. | **ADOPT**, Node 24 Debian slim base; multi-stage build and non-root runtime. |
| Official Python image | Runs the existing FastAPI processor without adding another application framework. | **ADOPT**, Python 3.13 slim Debian base; non-root runtime. |
| Official Nginx image | Serves the existing static Vite build and reverse-proxies same-origin API/health paths. Avoids a separate reverse-proxy service or a new application dependency. | **ADOPT**, Nginx 1.31.10 Alpine image; unprivileged listener on port 8080. |
| MariaDB and Valkey images | Existing selected versions and proofs of concept are already recorded in ADR 0004. | **RETAIN** MariaDB 11.8.10; Valkey remains optional until application queue integration. |
| Ollama image | Existing optional local inference provider; no integrated model call path exists yet. | **RETAIN** behind the `local-ai` profile; no default startup. |

No new npm or Python runtime dependency is introduced. The shared-contract workspace is an existing package; its existing TypeScript compiler emits a small ESM package before the web/API workflows run. The deployment uses Docker's supported multi-stage build, health checks and dependency conditions rather than introducing a custom orchestration layer. See [Compose startup order](https://docs.docker.com/compose/how-tos/startup-order/), [Compose jobs](https://docs.docker.com/compose/how-tos/jobs/) and the [official Nginx image](https://hub.docker.com/_/nginx).

## Decision

1. Add a root `compose.yaml` as the full application deployment. Keep `infra/docker-compose.yml` as the infrastructure-only path for host-native development.
2. Build the API, web frontend and processor from their current source and lock/configuration files. Compile the shared Zod contracts workspace to JavaScript and declarations before API/web build, typecheck, development and tests; export runtime JavaScript so production Node does not load TypeScript source. Use multi-stage Node builds, production-only API dependencies and non-root runtime users.
3. Serve the static web build and proxy `/api/` and `/health/` through one unprivileged Nginx container. The browser continues using relative same-origin API paths.
4. Use a one-shot migration service. It waits for MariaDB health; the API starts only after migrations complete successfully and its MariaDB readiness check passes; the web service waits for API health.
5. Persist MariaDB and assets in Docker named volumes. Keep the existing MariaDB volume name `personal-intelligence_mariadb_data` so the new stack reuses the database created by the infrastructure-only Compose file. Preserve the previous Valkey and Ollama volume names too.
6. Use a new named volume `personal-intelligence_asset_data` for container-managed asset storage. Existing host-native `.data/assets` files are **not** copied automatically; operators must back them up and migrate them before using metadata that refers to those objects.
7. Publish only the web port. Default the host binding to loopback. Put API, migration, processor, database and optional infrastructure on a private backend network; mark that network internal.
8. Keep Valkey behind the `queue` profile and Ollama behind `local-ai`. Neither is required for the currently implemented capture/inbox slice. The processor container currently exposes health endpoints only.
9. Require private-network/VPN access for remote machines. Do not expose the app directly to the public internet until authentication, authorization, quotas and abuse controls are implemented.
10. Keep Docker Compose configuration/build/startup smoke tests in CI. Treat the manual Windows Docker Desktop named-volume/bind-mount durability matrix in ADR 0008 as a separate acceptance gate; CI on hosted Linux is not a substitute.

## Consequences

### Benefits

- One command builds and starts the current application and applies pending migrations.
- Host Node/Python installations are optional for normal Docker deployment.
- The database, asset store and optional model/queue data persist independently of containers.
- Windows, Linux and NAS deployment share the same Compose contract; CPU architecture support depends on the selected upstream image tags.
- Service-to-service traffic stays on private Compose networks and only the web entry point is published.

### Constraints and follow-up

- The root Compose stack intentionally does not publish the MariaDB port. Host-native development continues to use the separate infrastructure Compose file.
- Stop the old infrastructure-only MariaDB container before starting the full stack; both containers must never use the same database volume concurrently.
- Existing native asset files need an explicit copy into the new named asset volume. Do not remove or recreate volumes during migration.
- The default loopback binding is local-only. A private LAN/VPN deployment must deliberately change the bind address and firewall policy; the app still has no authentication.
- The API backend network has no external route. Add narrowly scoped egress only when a reviewed acquisition/provider adapter actually needs it.
- Backups must capture MariaDB and the asset volume as one logical set. The manual PowerShell/Bash procedure is documented in `docs/DEPLOYMENT_BACKUP_RESTORE.md`; automation, encrypted retention and manual target-machine restore drills remain future work.
- Docker Desktop and target NAS filesystem durability, large upload behavior, restart recovery and process-termination tests remain to be performed on the user's actual runtime.
- The asset GC remains observe/dry-run only. No cleanup or deletion feature is enabled by this deployment.

## Manual target-machine validation (2026-11-30)

The user reported that the application loaded on Windows Docker Desktop, a TXT file uploaded successfully, and the uploaded file remained available after an API-container restart and full container removal/recreation. This verifies the tested container-lifecycle persistence only. It does not establish host-reboot durability, process-crash recovery, the full ADR 0008 failure-injection matrix, backup/restore recovery or target-NAS behavior.

## References

- [Docker Compose startup order](https://docs.docker.com/compose/how-tos/startup-order/)
- [Docker Compose one-shot jobs](https://docs.docker.com/compose/how-tos/jobs/)
- [Docker Compose overview](https://docs.docker.com/compose/)
- [Official Node.js image](https://hub.docker.com/_/node)
- [Official Python image](https://hub.docker.com/_/python)
- [Official Nginx image](https://hub.docker.com/_/nginx)
- [MariaDB image](https://hub.docker.com/_/mariadb)
- [Valkey image](https://hub.docker.com/r/valkey/valkey)
