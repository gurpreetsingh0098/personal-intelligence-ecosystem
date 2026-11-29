# MariaDB initialization

Place versioned SQL migrations in `packages/db/migrations` (application-managed) rather than relying on one-off Docker entrypoint initialization for schema evolution. The directory is reserved for optional first-boot scripts only.
