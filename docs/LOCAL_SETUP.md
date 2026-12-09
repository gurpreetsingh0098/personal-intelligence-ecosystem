# Local setup verification

PIE's setup verifier checks the selected environment file before the application stack is started. It is a read-only preflight: it does not create or edit environment files, generate or rotate credentials, or start/stop containers.

## Requirements

- Node.js 24 or newer and npm 10 or newer to run the verifier.
- Git, so the verifier can confirm local environment files are ignored.
- Docker Desktop with Docker Compose v2 only when using `--check-compose`.

Docker remains the application runtime; Node.js is required on the host only for this preflight and host-native development commands.

## First setup

From the repository root, copy the example file:

**PowerShell**

```powershell
Copy-Item infra/.env.example infra/.env
```

**Bash**

```bash
cp infra/.env.example infra/.env
```

Generate two independent random values. Run the command twice and set the results as `MARIADB_PASSWORD` and `MARIADB_ROOT_PASSWORD` in `infra/.env`:

```bash
node -e "console.log(require('node:crypto').randomBytes(32).toString('base64url'))"
```

Keep both values private and distinct. Do not commit `infra/.env`. When changing credentials on an existing installation, first understand the MariaDB volume's current users and credentials; changing the environment file alone does not rotate credentials stored inside an existing database.

The checked-in example intentionally contains placeholder credentials and is expected to fail validation until copied and configured.

## Run the checks

Run static checks against `infra/.env`:

```bash
npm run verify:setup
```

Select a different environment file explicitly:

```bash
npm run verify:setup -- --env-file path/to/local.env
```

Also ask Docker Compose to validate the full application configuration without starting any services:

```bash
npm run verify:setup -- --check-compose
```

The Compose check runs only `docker compose ... config --quiet`. It suppresses Compose output because resolved configuration can contain secrets. It does not require the Docker daemon to start application containers. When Docker is not installed, static checks remain available; the optional Compose check reports the missing CLI.

The verifier reports the names of invalid settings and corrective steps. It never prints configured values, secret contents, or the resolved Compose configuration. A successful check does not modify the selected file or credentials.

## Network exposure

The default `APP_BIND_ADDRESS=127.0.0.1` keeps the web entry point local to the machine. Keep this setting unless there is a deliberate need for access from another trusted device.

For a private LAN only, set all three values to match the machine's private IPv4 address and port:

```dotenv
APP_BIND_ADDRESS=192.168.1.40
APP_PORT=8080
APP_ORIGIN=http://192.168.1.40:8080
PIE_ALLOW_LAN_EXPOSURE=true
```

Replace the example address with the machine's actual private LAN address. The verifier emits a warning because PIE does not yet implement authentication. Restrict access to a trusted private network and configure the host firewall accordingly. Wildcard bindings (`0.0.0.0`) and public host addresses are rejected; public Internet exposure is not supported.

## What is checked

- MariaDB application and root credentials are present, strong enough for local setup, not known example placeholders, and different from one another and the database/user names.
- TCP ports are numeric and within `1–65535`; `APP_ORIGIN` is a valid HTTP(S) origin consistent with `APP_BIND_ADDRESS` and `APP_PORT`.
- Docker image references and the application image tag use valid syntax.
- Loopback remains the default. LAN binding requires `PIE_ALLOW_LAN_EXPOSURE=true`; wildcard and public binding are rejected.
- Local `.env` files are ignored by Git, and tracked `.env` files are limited to the repository's approved example templates.
- Optional Docker Compose interpolation and configuration are valid when `--check-compose` is supplied.

The verifier does not test host/NAS filesystem durability, database restore integrity, GPU performance, application readiness, or whether credentials stored in an existing MariaDB volume match the selected file. Those remain separate deployment validation tasks.
