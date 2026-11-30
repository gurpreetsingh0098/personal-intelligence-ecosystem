# ADR 0010: Paired backup and restore for application data

- **Status:** Accepted
- **Date:** 2026-11-30
- **Scope:** Manual, portable backup and restore of the current Compose application's MariaDB database and content-addressed asset volume.

## Context

Capture metadata lives in MariaDB; original uploaded bytes live in the separate Docker named volume `personal-intelligence_asset_data`. Neither alone is a complete backup. Restoring metadata without matching objects creates missing-file references; restoring objects without metadata does not restore application state.

## Open-source and tool evaluation

Search date: 2026-11-30.

| Candidate | Fit and evidence | Decision |
|---|---|---|
| MariaDB `mariadb-dump` from the selected MariaDB 11.8.10 image | Official logical-backup utility. `--single-transaction` supports transactional InnoDB tables; `--quick`, `--routines`, `--events` and `--triggers` cover streaming and database objects. `--add-drop-database` with `--databases` makes restore replace the target schema. See the [official option reference](https://mariadb.com/docs/server/clients-and-utilities/backup-restore-and-import-clients/mariadb-dump). | **ADOPT** for the current relatively small application database. |
| Docker named-volume mount plus `tar` in a short-lived Alpine container | Uses the existing Docker volume API and standard archive utility. Backup mounts the asset volume read-only; restore validates the archive before replacing its contents. | **ADOPT** for portable asset snapshots. No permanent sidecar. |
| [Restic](https://github.com/restic/restic) 0.20.0, BSD-2-Clause | Cross-platform encrypted/deduplicated snapshots; useful for scheduled/off-site retention but does not replace paired database/asset consistency. It introduces repository, password and retention configuration. See the [0.20.0 release](https://github.com/restic/restic/releases/tag/v0.20.0). | **DEFER** until encrypted, incremental and off-site backup is required. |

No new application runtime dependency is introduced. Manual PowerShell/Bash procedures are documented; CI exercises the pair with disposable data.

## Decision

1. Treat the MariaDB application database and `personal-intelligence_asset_data` volume as one logical backup set.
2. Stop the API and other writers before backup. The selected tables use InnoDB; `mariadb-dump --single-transaction --quick` provides a transactional snapshot. Do not run migrations or DDL concurrently.
3. Use the database container's own `mariadb-dump` binary. Include triggers, routines, events and drop/create database statements.
4. Archive the asset volume with a short-lived utility container, mounted read-only during backup.
5. Store both files with SHA-256 checksums outside Docker volumes, preferably on a separate encrypted/off-host destination. The procedure does not encrypt the backup.
6. Restore only after checksum verification and a separate safety backup. Stop Compose without `-v`, start MariaDB alone, import SQL, replace asset-volume contents, then start the full stack.
7. Exclude Valkey and Ollama until they hold durable application state; update this ADR before relying on either for user data.
8. Defer scheduling, retention, encryption and remote replication until an operational requirement justifies a dedicated backup tool.

## Consequences

- A portable operator procedure exists for Windows PowerShell and Linux/NAS shells.
- CI verifies that database metadata and matching uploaded bytes survive volume deletion/recreation and remain verifiable/downloadable after restore.
- A manual restore drill on the user's Windows host and target NAS remains an acceptance gate; hosted CI does not substitute for target-storage validation.
- Backups contain user content. SHA-256 detects accidental corruption, not malicious replacement.
- This is a logical database dump plus an asset archive, not a physical hot backup or point-in-time recovery system.

## References

- [MariaDB `mariadb-dump` reference](https://mariadb.com/docs/server/clients-and-utilities/backup-restore-and-import-clients/mariadb-dump)
- [MariaDB backup and restore overview](https://mariadb.com/docs/server/server-usage/backup-and-restore/backup-and-restore-overview)
- [Restic project and licence](https://github.com/restic/restic)
- [Restic 0.20.0 release](https://github.com/restic/restic/releases/tag/v0.20.0)
