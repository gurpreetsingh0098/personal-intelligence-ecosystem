# Curated AI development toolkit

**Review date:** 2026-11-30  
**Scope:** Coding-agent workflows, specialist skills, design and diagram tools, codebase understanding and development-time QA for this repository.

This is a **routing catalogue**, not an instruction to install every repository. Re-check the current source, release, exact skill files, license, hooks, scripts and permissions before installing or running anything. These are development-time tools, not production dependencies.

## Operating rules

1. Keep [AGENTS.md](../AGENTS.md), current ADRs, source code, tests and CI as the source of truth.
2. Select one primary workflow for a substantial task and only a few complementary specialist skills.
3. Do not load hundreds of skills into every session or combine overlapping orchestrators.
4. Review scripts, hooks, MCP permissions, network behavior and data egress before enabling them.
5. Do not install globally, enable persistent hooks, add MCP servers, run remote installers or add dependencies solely because a project is listed here.
6. Report only verification actually performed. A skill's suggested command or self-reported score is not proof.
7. Keep agent tooling separate from application runtime dependencies.

## Primary engineering workflows

Choose **one** primary workflow/orchestrator per substantial change. These libraries overlap; combining all of them creates duplicate planning, redundant test cycles, unnecessary subagents and noisy reviews.

| Source | Useful capabilities | When to use it here | Adoption decision and caveats |
|---|---|---|---|
| [ECC — Everything Claude Code](https://github.com/affaan-m/ECC) | Broad skills, specialist agents, rules, hooks, memory and AgentShield. Includes planning, TypeScript, React, Python, MySQL/MariaDB, Docker, TDD, verification and security. | General skill discovery and targeted specialist help across our stack. | **Primary toolbox reference.** MIT. Previously reviewed at release 2.2.3. Select individual skills; do not install the full catalogue or enable all hooks. |
| [Matt Pocock — Skills for Real Engineers](https://github.com/mattpocock/skills) | `codebase-design`, `domain-modeling`, `tdd`, `diagnosing-bugs`, `code-review`, `to-spec`, `to-tickets`, `improve-codebase-architecture`. | Deep-module design, domain modelling, bug diagnosis, TDD, specs and architecture simplification. | **Adopt selectively.** MIT. Do not run its setup workflow blindly; it may configure issue-tracker labels and documentation locations that differ from this repository. |
| [Superpowers](https://github.com/obra/superpowers) | Brainstorming, spec approval, implementation plans, red/green TDD, subagent execution, code review and branch completion. | Complete feature lifecycle when a change justifies structured planning and test-first implementation. | **Adopt selectively.** MIT. Its checkpoint/subagent conventions do not override our coherent-PR and commit-batching rules. |
| [Addy Osmani — Agent Skills](https://github.com/addyosmani/agent-skills) | 26 lifecycle skills including spec-driven development, incremental implementation, TDD, API design, browser QA, security, accessibility, performance, observability, CI/CD and deprecation. | Fill specialist gaps, especially browser QA, accessibility, API design and observability. | **Adopt selectively.** MIT. Do not layer the entire lifecycle over ECC, Superpowers or Matt Pocock's flows. |
| [Ponytail](https://github.com/DietrichGebert/ponytail) | Minimal-change/YAGNI discipline, reuse-before-build, diff review and repository audits. | Challenge unnecessary abstractions, dependencies, options and code during planning and review. | **Adopt as a review lens.** MIT. Least code must still satisfy behavior, tests, security and operational requirements. |
| [Cloudflare — Security Audit Skill](https://github.com/cloudflare/security-audit-skill) | Multi-phase audit: reconnaissance, coverage-led hunting, independent candidate verification, machine-readable findings and source verification. | Explicit repository security audits, release reviews and scoped penetration-testing preparation. | **Adopt for scoped audits.** MIT. Requires Node.js, tool-capable agents and an OS-enforced sandbox for target-controlled execution. Without that sandbox, blocked leads remain `needs_validation`; do not execute project builds, tests or fixtures in an ordinary agent environment. |

### Workflow selection

- **Small bug or narrow change:** inspect the relevant code and tests; use one focused ECC or Matt Pocock skill; run project checks and review the diff.
- **Non-trivial feature:** use either Superpowers or Matt Pocock's spec/TDD flow as the primary process. Add ECC or Addy skills only for missing specialist coverage.
- **Architecture change:** use Matt's domain-modelling/codebase-design skills or ECC's planner/architecture audit, then record settled decisions in our numbered ADR sequence.
- **Pre-merge:** run repository validation, inspect actual GitHub Actions results and perform a dedicated agent-side code-review pass against standards and the issue/spec. Human review is optional owner feedback, not a required gate; add Ponytail as a simplification pass where useful.
- **Security-sensitive change:** perform a focused security review during implementation; reserve Cloudflare's full audit for a deliberate, sandboxed audit.

## UI, visual design and motion

These projects solve different visual problems. Do not apply their default styles or lint rules indiscriminately to the same surface.

| Source | Strength | When to use it here | Adoption decision and caveats |
|---|---|---|---|
| [Impeccable](https://github.com/pbakaus/impeccable) | Design vocabulary (`critique`, `audit`, `polish`, `bolder`), design-system documentation and deterministic checks for accessibility, performance, theming and responsiveness. | **Existing application UI:** inspect a screen/component, prioritize usability issues and refine it without redesigning everything. | **Preferred first design review.** Apache-2.0. Checks are evidence, not infallible design laws; our product requirements remain authoritative. |
| [Taste Skill](https://github.com/Leonxlnx/taste-skill) | Art direction, reference imagery, layout/type/motion guidance and a real-browser finish gate. | Marketing websites, landing pages and major web-page redesigns. | **Adopt selectively.** MIT. Version reviewed: 2.5.1. Requires Node 22+ and Chrome/Edge/Chromium. It includes a Stop hook; review and explicitly enable hooks only when needed. Website conventions are not universal rules for dense app screens. |
| [Hallmark](https://github.com/Nutlope/hallmark) | Fifty visual themes, page-specific macrostructures, anti-AI-slop rules, browser linting and fresh-context review. | New standalone pages or explicitly requested redesigns needing a distinct visual direction. | **Adopt selectively.** MIT. Version reviewed: 2.0.0. Its skill says not to apply it to an existing design unless explicitly named. Its hard rules (hero height, copy density and CSS conventions) may not fit every product UI. |
| [Emil Kowalski — Skills for Designers and Engineers](https://github.com/emilkowalski/skills) | Animation choices, motion review, easing/duration and finding where motion helps or should be removed. | Micro-interactions, dialogs, drawers, transitions, gestures and motion/accessibility reviews. | **Adopt selectively.** MIT. Preserve reduced-motion support; do not add animation without UX value. |

**Design selection:** Impeccable is the default for an existing product screen; Taste or Hallmark is selected for new/marketing pages or an explicitly requested visual direction; Emil is a focused motion specialist. Never let one of these tools replace product behavior, responsive requirements or accessibility acceptance criteria.

## Diagrams and visual explanations

| Source | Strength | When to use it here | Adoption decision and caveats |
|---|---|---|---|
| [Diagram Design](https://github.com/cathrynlavery/diagram-design) | 52 editorial diagram types, brand-aware palettes/typography, self-contained HTML + SVG output and import/export. | Architecture, data-flow, sequence, trust-boundary, roadmap and product-explainer diagrams in documentation. | **Adopt as a documentation tool.** MIT. Inspect generated HTML/SVG and any network-assisted brand onboarding; do not paste generated markup into the app without review. |
| [Anatomy](https://github.com/wheresryan22/anatomy) | Explains a technical concept by building an interactive physical/mechanical object with coherent moving parts and live readouts. | When a mechanical analogy genuinely matches the concept (for example, a pin-tumbler lock for cache-key validation). | **Specialist method.** MIT. Use only for physical-object explanations, not as a substitute for source code, conventional architecture diagrams or ordinary prose. This environment already has an Anatomy routing skill; load upstream instructions when invoked. |

## Codebase understanding and browser QA

| Source | Strength | When to use it here | Adoption decision and caveats |
|---|---|---|---|
| [Graphify](https://github.com/Graphify-Labs/graphify) | Turns source, documentation, SQL schemas and configs into a queryable graph; local deterministic AST extraction, with optional semantic extraction and MCP. | Discover cross-file dependencies, architectural seams and change impact during repository-wide audits. | **POC recommended; not a runtime dependency.** PyPI package: `graphifyy`; CLI: `graphify`. Reviewed package version 0.9.123, Apache-2.0 metadata, Python 3.11.5–3.14. Start in local AST-only mode, exclude secrets/generated artifacts, and do not enable semantic/model extraction or remote ingest without explicit data-egress review. |
| [Microsoft Playwright CLI + Skills](https://github.com/microsoft/playwright-cli) | Token-efficient interactive browser automation, headed sessions, a live screencast/remote-control dashboard, page snapshots, screenshots, viewport resizing, browser emulation, console/network inspection and traces. | **Default interactive browser viewer** for local application inspection and exploratory UI testing. | **Adopt as the default local browser tool.** Apache-2.0; reviewed version `@playwright/cli@0.1.25`, Node.js >=20. Install the workspace skill with `playwright-cli install --skills=agents`. Keep the CLI and browsers out of production images. |
| [Playwright Test](https://playwright.dev/docs/intro) | Deterministic cross-browser UI tests, device/viewport projects, traces, web-first assertions and screenshot comparisons. | Repeatable browser smoke tests, interaction coverage and visual regression once the maintained E2E suite exists. | **Preferred automated test framework.** Apache-2.0; reviewed stable `@playwright/test@1.65.1`. Add as a pinned dev dependency with the npm lockfile, config, initial tests and CI job in one implementation batch; not yet installed in this repository. Keep screenshot baselines in the same pinned OS/browser environment. |
| [Chrome DevTools MCP](https://github.com/ChromeDevTools/chrome-devtools-mcp) | Chrome network and console diagnostics, screenshots, performance traces, request inspection and debugging. | Deeper Chrome-specific network/performance investigation when the Playwright CLI is insufficient. | **Optional specialist only.** Apache-2.0. Do not use it alongside Playwright CLI as a second default browser controller; add only for a concrete diagnostic need and review MCP permissions. |

### Graphify proof-of-concept gate

Before making Graphify a regular tool, verify on a disposable/local checkout that it:
- maps our TypeScript/TSX, Python, SQL and Markdown accurately enough to help navigation;
- excludes `.env`, secrets, generated artifacts, binaries and unrelated large directories;
- runs in local AST-only mode without external model calls or URL ingestion;
- has acceptable Windows performance and produces reproducible, disposable output;
- adds value beyond existing code search and editor navigation.

Do not commit generated graphs by default. Graphify's code graph is not the product's canonical MariaDB knowledge graph.

See [Browser QA and visual inspection](BROWSER_QA.md) for the pinned CLI/skill setup, local responsive viewport matrix, interactive dashboard, safety rules and the planned Playwright Test integration. The current repository does not yet include the Playwright Test dependency or maintained E2E suite; introduce both together with a lockfile-backed test/CI batch.

## Agent orchestration: defer the runtime

| Source | Strength | When to use it here | Adoption decision and caveats |
|---|---|---|---|
| [Ruflo](https://github.com/ruvnet/ruflo) | Multi-agent orchestration, swarms, plugin coordination, memory/knowledge graph, background workers, provider routing and federation. | Re-evaluate when Phase 6 (agents and controlled automation) needs persistent orchestration, multi-agent coordination or a local control plane. | **Defer.** MIT. Reviewed npm package: `claude-flow` 3.80.12, Node.js >=20. It introduces a substantial runtime, plugin and security surface. Do not add it to the current app or deploy it just to parallelize coding tasks; first prove a concrete gap with a small POC. |

## Additional discovery sources

These are useful places to find a missing capability, not approved wholesale installations.

| Source | Useful areas | Status and caveat |
|---|---|---|
| [Anthropic Skills](https://github.com/anthropics/skills) | `webapp-testing`, `mcp-builder`, `skill-creator`, document workflows and progressive-disclosure examples. | **Reference/select by skill.** The repository says many individual skills are Apache-2.0; do not assume every directory has identical licensing. Inspect the selected skill's own notices and dependencies. This is an examples repository, not a production guarantee. |
| [wshobson/agents](https://github.com/wshobson/agents) | Broad catalog of engineering agents and skills for backend, frontend, Python, infrastructure and security. | **Secondary discovery catalog.** MIT. Search only for a specific gap; it overlaps substantially with ECC and Addy/Matt resources. |
| [Vercel Agent Skills](https://github.com/vercel-labs/agent-skills) | React best practices, web-design guidance and writing/documentation workflows. | **Watchlist only.** Promising for frontend quality, but no root `LICENSE` file was present in the reviewed repository tree. Do not copy, vendor or install until the license for the exact skill/package is established. |

## Explicit non-goals

- Do not install ECC, Superpowers, Matt Pocock, Addy Osmani and wshobson as five always-on orchestration systems.
- Do not install every agent, skill, hook, MCP server or plugin in a repository.
- Do not add Ruflo, Graphify, Playwright CLI/Test, browser binaries, MCP servers or design tooling to the production Compose stack.
- Do not replace Biome/Ruff, MariaDB/Kysely, GitHub Actions or our acceptance criteria with generic skill defaults.
- Do not run third-party installers or enable persistent hooks until their code and permissions are reviewed.
- Do not send private source, project documentation, customer data or credentials to external services during skill execution without explicit approval.

## Review record and maintenance

- Initial review: 2026-11-30.
- Core source licenses were checked against repository license files where available; Graphify's package license was checked in `pyproject.toml`. Anthropic's individual skill licenses vary. Vercel's agent-skill repository root had no license file in the reviewed tree.
- This catalogue does not pin every external skill to a commit. Re-check source, release, license, installation behavior and security before enabling a tool for a particular task.
- When a tool becomes a recurring dependency, record its exact version/commit, owner, update method, proof-of-concept results, data-egress boundaries and removal path in the relevant ADR or adoption record.
