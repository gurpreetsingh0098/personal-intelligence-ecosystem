# Contributing

Thank you for helping improve the Personal Intelligence Ecosystem (PIE). The project is evolving; check the roadmap and open pull requests before starting a substantial change.

## Before making a change

1. Read [AGENTS.md](AGENTS.md), the relevant architecture decision records and [the open-source adoption policy](docs/OPEN_SOURCE_ADOPTION.md).
2. Search for existing issues and pull requests so work is coordinated and not duplicated.
3. Keep changes focused and preserve the local-first, privacy-first and evidence/provenance boundaries.
4. Do not commit credentials, private URLs, personal datasets, captured media, local databases, backups, screenshots containing private data or generated build artifacts.
5. For a new dependency or external tool, record its exact version, license, security/maintenance review and why reuse is preferable to a first-party implementation.

## Development environment

The full application runs with Docker Desktop and Docker Compose v2. Follow the [README setup instructions](README.md). Host-native development additionally requires Node.js 24+, npm 10+ and Python 3.13.

Install the locked JavaScript workspace dependencies:

```powershell
npm ci --no-audit --no-fund
```

For TypeScript, API, contracts and web changes, run the relevant checks:

```powershell
npm run lint
npm run format:check
npm run typecheck
npm run typecheck:contracts
npm run build
```

API integration tests require a configured MariaDB test database:

```powershell
npm run test:api
```

For Python processor changes:

```powershell
python -m pip install -e "services/processor[dev]"
ruff check services/processor
ruff format --check services/processor
python -m pytest -q services/processor/tests
```

For Docker/runtime changes, validate the Compose configuration and run the relevant smoke tests using the commands in the [README](README.md) and [CI workflow](.github/workflows/ci.yml). Windows filesystem changes must also be exercised on Windows/NTFS.

Report exactly which checks were run and their results. Do not describe a check as passing unless its output was inspected. Browser screenshots, traces and local application data belong in ignored local directories; never commit them unless a deliberately reviewed fixture is required.

## Pull requests

- Use one PR per coherent milestone, not one PR per small commit.
- Explain the user-visible behavior, architecture changes, migration/rollback impact, security considerations and any trade-offs.
- Include focused tests and update documentation/ADRs when behavior or system boundaries change.
- Keep PRs reviewable. Do not rewrite shared branch history without coordinating with the maintainer.
- Do not merge around failing or missing required checks. State any CI or environment blocker clearly.

## License and contributions

Project-owned code and documentation are licensed under the MIT License; see [LICENSE](LICENSE). By submitting a contribution, you confirm that you have the right to contribute it and agree that the contribution is provided under the same MIT License. You retain copyright in your contribution. No separate contributor license agreement is currently required.

Do not submit code, documentation, models, datasets, media or other material that you do not have permission to contribute under the applicable terms. Third-party components retain their own licenses and notices.
