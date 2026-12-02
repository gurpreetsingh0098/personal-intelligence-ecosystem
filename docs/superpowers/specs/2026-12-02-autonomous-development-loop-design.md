# Autonomous Development Lifecycle — Design Specification

**Status:** Proposed
**Date:** 2026-12-02
**Scope:** Development-time automation for the Personal Intelligence Ecosystem repository. This is separate from runtime agents that may eventually operate inside the PIE product.

## Goal

Establish a repeatable, auditable development workflow that can take an eligible task from backlog selection through planning, test-first implementation, independent review, verification, durable learning and process improvement with minimal human intervention.

The lifecycle is:

`PLAN → TEST → IMPLEMENT → REVIEW → VERIFY → REMEMBER → IMPROVE → PLAN`

The loop repeats only when the next task is eligible and all policy gates are satisfied.

## Current-state constraints

- The repository already has a substantial `AGENTS.md`, `docs/ROADMAP.md`, CI workflows, a curated development toolkit and Superpowers plan/spec conventions.
- `AGENTS.md` requires reuse-first research, project-owned quality tooling, coherent pull requests, inspection of CI failures, truthful verification reports and GitHub auto-merge only after review and required checks.
- The existing roadmap's Phase 6 already reserves agent registry, tool permissions, scoped memory, orchestration, approval policy, review queue and replayable audit history.
- `docs/DEVELOPMENT_TOOLKIT.md` explicitly defers heavyweight agent orchestration (including Ruflo) until a concrete gap is demonstrated.
- The first implementation should therefore compose existing repository policies, skills, GitHub and CI before introducing a new agent runtime.

## Product boundary

This specification concerns autonomous software delivery against this repository. It does not authorize PIE's future product agents to modify code, access arbitrary tools, trade, delete user data, publish externally or deploy production systems.

## Operating model

### 1. PLAN

- Select the highest-priority eligible issue from the approved backlog using explicit priority, dependency, risk and readiness rules.
- Read repository instructions, roadmap, relevant ADRs, existing code, tests and prior learning before proposing changes.
- Perform reuse/open-source research required by `docs/OPEN_SOURCE_ADOPTION.md`.
- Produce a concise problem statement, non-goals, acceptance criteria, affected files/contracts, risk classification, test strategy and dependency edges.
- Split multi-session work into independently reviewable tickets with explicit blockers.
- Do not implement when requirements are ambiguous, contradictory or missing a consequential decision; record the blocker and request only the required human input.

### 2. TEST

- Identify the behavior and regression risks before implementation.
- Add or update the smallest meaningful failing test first.
- Run it and record evidence that it fails for the intended reason.
- Include unit, integration, contract, security and browser tests according to the change's risk and surface.
- For UI changes, define desktop/tablet/mobile and keyboard/accessibility acceptance before implementation.
- Configuration-only or generated artifacts may use the repository's documented exception; record why TDD does not apply.

### 3. IMPLEMENT

- Work on an isolated, task-scoped branch or worktree from the verified base.
- Implement the smallest complete change that satisfies the acceptance criteria.
- Follow the project's stack, architecture boundaries, security requirements and existing conventions.
- Keep external content and model output untrusted; never treat captured content as agent instructions.
- Use allowlisted tools and least privilege. Keep secrets out of prompts, logs, commits and memory.
- Keep changes within one coherent milestone/PR; do not create a PR for every tiny task.
- Stop on unexpected destructive operations, credential exposure, scope expansion or an unresolvable dependency.

### 4. REVIEW

- Run an independent reviewer with only the diff, specification, acceptance criteria and required repository context.
- Review two axes: correctness against the specification and compliance with repository standards.
- Check security, privacy, data loss, migrations, backward compatibility, accessibility, performance and unnecessary complexity.
- Classify findings as Critical, Important or Minor.
- Fix Critical and Important findings before advancing; document justified Minor follow-ups.
- Re-review after material fixes. The implementer cannot self-approve its own work.

### 5. VERIFY

- Run targeted checks first, then the full repository checks relevant to the change.
- Inspect complete command output and exit status; verify build, tests, formatting, lint, typechecks, Docker/Compose and browser checks as applicable.
- Inspect actual GitHub Actions job logs, not just summary badges.
- Re-read the acceptance criteria and verify each one with evidence.
- Confirm the final diff, generated files, dependency/lockfile changes and migration behavior.
- Open/update the coherent PR with test evidence, screenshots/traces for visual changes and known limitations.
- GitHub auto-merge may be enabled only after the review is clean, all required checks are satisfied or pending solely on configured branch protections, and no known blocker remains. Never bypass protection.
- Production deployment, irreversible data changes, external publication, paid services, account/security changes and other consequential actions require explicit authorization unless a separately approved policy precisely permits them.

### 6. REMEMBER

Persist only durable, useful, reviewable knowledge:
- settled architectural/product decisions in numbered ADRs;
- feature intent and acceptance in specs/issues;
- executable behavior in tests and fixtures;
- recurring engineering rules in `AGENTS.md` or the relevant specialist guide;
- environment/tooling discoveries in `docs/DEVELOPMENT_TOOLKIT.md`;
- task outcomes, verification evidence and unresolved risks in PRs and roadmap notes.

Every memory entry must include source/evidence, date or version where relevant, scope, confidence/status and a review trigger when it can become stale. Prefer links to primary records over duplicating them. Do not store secrets, personal data, raw private conversations, hidden chain-of-thought, transient speculation or unverified agent claims. Promote a lesson into shared instructions only after it is reproducible and reviewed.

### 7. IMPROVE

- Run a short retrospective after each coherent milestone and after any failed or expensive run.
- Identify root causes, not symptoms: missing tests, unclear contracts, weak instructions, absent tooling, poor decomposition, flaky CI or unsafe permissions.
- Convert repeatable failures into deterministic tests, CI checks, validation scripts or clearer repository instructions.
- Convert judgment lessons into concise review standards or skill guidance.
- Remove obsolete instructions, duplicate checks and unused abstractions when evidence supports removal.
- Reassess the workflow against its evaluation fixtures and metrics.
- Return to PLAN with updated backlog and durable knowledge.

## Autonomy and approval policy

### Autonomous by default

The agent may inspect repository content, search approved sources, plan, create tests, implement scoped changes, run local/CI checks, request independent review, update documentation, create/update a branch and PR, and enable GitHub auto-merge when all repository rules are met.

### Human approval required

- Product decisions that materially change scope or user-visible behavior and cannot be derived from accepted specifications.
- Production deployments or changes to live infrastructure.
- Destructive data operations, irreversible migrations or deletion of user-owned information.
- Secret, credential, permission, branch-protection or repository-visibility changes.
- External publication, messages, purchases or paid resource usage.
- Any security exception, policy bypass or action outside the allowlist.

### Stop conditions

Stop and report rather than improvising when:
- a required secret, permission or human-only action is unavailable;
- tests cannot be made deterministic or the required environment is unavailable;
- a critical/important review finding cannot be safely resolved;
- the base branch moves unexpectedly or merge conflicts threaten unrelated work;
- the change exceeds its approved scope;
- evidence is insufficient to claim verification;
- an action could expose private data or cause irreversible impact.

## Architecture and adoption decisions

1. Start with a documented workflow and existing GitHub/CI/skill integrations; do not introduce a new orchestration service in the first milestone.
2. Keep GitHub issues/PRs as the shared work queue and review record; keep source-controlled Markdown specs, plans and ADRs as durable design memory.
3. Keep CI as the deterministic verification authority; agent judgments supplement but never replace test results.
4. Use one primary engineering workflow per task (Superpowers or Matt Pocock), plus only necessary specialist guidance.
5. Use independent review for meaningful changes.
6. Evaluate a persistent orchestrator only after the lightweight workflow has measurable limitations. Any POC must assess maintenance, permissions, data egress, replayability, cost and safe cancellation before adoption.
7. Do not add development-agent dependencies to the PIE production images or application runtime.

## Success measures

- Eligible tasks complete end-to-end without routine user prompting.
- Every implementation has a linked spec/plan, failing-test evidence where applicable, independent review and fresh verification evidence.
- Zero policy bypasses, secret leaks or unapproved destructive/production actions.
- All required CI checks pass before protected integration.
- Every failed run has a recorded cause and actionable next step.
- Repeated failure classes become regression tests or deterministic checks.
- Shared memory remains concise, sourced and current.
- Median agent rework, CI reruns and review findings trend down without reducing test coverage or review quality.

## Non-goals

- Building a general-purpose multi-agent framework before proving a need.
- Installing every skill or enabling every hook.
- Autonomous production deployment or irreversible operations by default.
- Treating model confidence, self-reported completion or a green partial test as proof.
- Storing private reasoning transcripts as project memory.
