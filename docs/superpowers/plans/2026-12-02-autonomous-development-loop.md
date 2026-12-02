# Autonomous Development Lifecycle Implementation Plan

> **For agentic workers:** Use the repository's approved engineering workflow to implement this plan task-by-task. Steps use checkbox syntax for tracking.

**Goal:** Establish a safe, auditable, increasingly autonomous development loop for PIE: plan, test, implement, review, verify, remember and improve.

**Architecture:** Begin with a source-controlled workflow contract composed from the existing GitHub issue/PR process, GitHub Actions, repository instructions and selected engineering skills. Add deterministic automation only where the current workflow demonstrates a repeatable gap. Keep orchestration out of the production runtime and defer a dedicated agent platform until a measured proof-of-concept justifies it.

**Tech Stack:** GitHub Issues and Pull Requests, GitHub Actions, Markdown specs/plans/ADRs, existing Node 24 + npm workspaces, Biome, TypeScript, Ruff, pytest, Docker Compose and the repository's documented Playwright tooling.

**Spec:** [Autonomous Development Lifecycle design specification](../specs/2026-12-02-autonomous-development-loop-design.md)

## Global Constraints

- Follow root `AGENTS.md`, current ADRs, `docs/DEVELOPMENT_TOOLKIT.md` and `docs/OPEN_SOURCE_ADOPTION.md`.
- Keep one primary workflow per task; do not stack overlapping orchestrators.
- Preserve coherent PR boundaries and the repository's GitHub auto-merge policy.
- Do not bypass branch protection, required checks, review or security policy.
- Do not introduce a new agent runtime, MCP server, global hook or production dependency in the initial milestones.
- Keep secrets, private user data, hidden reasoning and unverified claims out of durable memory.
- Production deployments, destructive data changes, external publication and permission/secret changes require explicit authorization.
- All claims of completion require fresh verification evidence.

## Review Focus

- Ambiguous requirements or hidden dependencies: block planning from silently inventing product decisions.
- Tests that pass without proving the requested behavior: verify a meaningful red/green cycle.
- Untrusted captured content or model output: ensure it cannot become executable instructions or bypass policy.
- Partial or stale verification: require fresh full output and inspect GitHub job logs.
- Memory pollution or secret leakage: validate every promoted memory record and its provenance.

---

## Phase 0 — Baseline and workflow contract

**Goal:** Make the existing rules executable and discoverable before adding orchestration.

**Files:**
- Modify: `docs/ROADMAP.md`
- Modify: `AGENTS.md` only where a small, proven gap is identified
- Reference: `docs/DEVELOPMENT_TOOLKIT.md`, `docs/OPEN_SOURCE_ADOPTION.md`, `docs/ARCHITECTURE.md`

- [x] Inventory existing issue templates, PR templates, branch protection, required checks, CI workflows, nested agent instructions and plan/spec conventions.
- [x] Map each lifecycle stage to an existing source of truth; identify duplicate or contradictory instructions.
- [x] Define the task eligibility rubric: priority, dependency, risk, scope clarity, testability and required human decisions.
- [x] Define risk tiers and approval requirements, including explicit stop conditions.
- [ ] Record baseline metrics: PR lead time, CI reruns, review findings, escaped regressions and tasks blocked on missing context. Historical metrics are not available from the current repository/API snapshot; collect these during the controlled pilot rather than fabricate a baseline.
- [x] Run a tabletop scenario for one small bug, one UI feature and one security-sensitive change; document required gates in the workflow runbook.
- [x] Review the workflow for minimal duplication before proposing new scripts or dependencies.

**Exit gate:** A developer/agent can identify the next eligible task, required skill/workflow, expected evidence and approval boundary without relying on undocumented conversation history. **Status: operational foundation added; baseline metrics remain open until pilot telemetry exists.**

## Phase 1 — Planning and task decomposition

**Goal:** Turn a backlog item into a bounded, executable, traceable work package.

**Files:**
- Create/update: `docs/superpowers/specs/YYYY-MM-DD-<feature>-design.md`
- Create/update: `docs/superpowers/plans/YYYY-MM-DD-<feature>-implementation.md`
- Use: GitHub issue templates and PR templates where present

- [x] Define a consistent issue intake schema: problem, user impact, desired outcome, non-goals, acceptance criteria, constraints, risk and evidence.
- [x] Define when to use a short plan versus a full spec and dependency-linked tickets.
- [x] Require explicit file/module impact, test plan, rollback/recovery notes and reuse research for material changes.
- [x] Ensure task decomposition creates independently reviewable vertical slices, not arbitrary layers or tiny PRs.
- [x] Add a documented readiness gate that blocks implementation when requirements, authorization, test environment or dependencies are missing; deterministic enforcement is deferred until the orchestration phase.
- [x] Test the process against representative roadmap tasks (content collections, UI analysis and destructive asset collection) and record risk/readiness outcomes.

**Exit gate:** Every implementation-ready task has a source-linked spec/plan, acceptance criteria, dependency edges, risk tier and verification strategy.

## Phase 2 — Test-first implementation harness

**Goal:** Make test-first development and isolated changes the default behavior.

**Files:**
- Modify: relevant package test scripts and CI only when a demonstrated gap exists
- Create: focused test fixtures/evaluation cases for workflow behavior

- [x] Inventory existing unit, API integration, Python, Compose and browser-test coverage; record gaps in `docs/superpowers/reviews/2026-12-02-test-harness-baseline.md`.
- [x] Define the red/green evidence record for behavior changes: exact test, expected failure reason, implementation result and final pass in the workflow runbook.
- [x] Require task-scoped branch/worktree isolation and one active writer per worktree; document conflict, resume and cancellation rules.
- [ ] Add only the missing deterministic tests for workflow gates, idempotency, cancellation, retries and resume behavior.
- [x] Establish a bounded retry policy: retry transient infrastructure failures only; do not repeat deterministic test failures without a new diagnosis or change.
- [x] Require secrets/private data to be redacted from logs and artifacts; treat external content and model output as untrusted.
- [ ] Add browser QA coverage for user-visible changes when the maintained Playwright setup is ready. The first bounded implementation is tracked in [issue #37](https://github.com/gurpreetsingh0098/personal-intelligence-ecosystem/issues/37); its design and execution plan are committed on [`test/playwright-browser-smoke`](https://github.com/gurpreetsingh0098/personal-intelligence-ecosystem/tree/test/playwright-browser-smoke). Implementation remains pending a local npm/Docker/browser-capable environment.

**Exit gate:** A representative change can be implemented from a failing test in an isolated branch, with reproducible checks and no reliance on agent self-report.

## Phase 3 — Independent review and verification gates

**Goal:** Prevent the implementer from being the only judge of its own work.

**Files:**
- Modify: `.github/workflows/ci.yml` only for deterministic, missing checks
- Use: PR templates, review guidance and GitHub branch protection

- [x] Define the independent review input packet: base/head SHA, linked spec, acceptance criteria, test evidence and security context in the PR template.
- [x] Define severity levels and required remediation for Critical, Important and Minor findings in the workflow runbook.
- [x] Require a fresh diff review against the updated head SHA after material remediation.
- [x] Define the verification matrix by change type: TypeScript/API, Python, database migration, Docker, security, UI/browser and documentation.
- [x] Require complete output, exit status and GitHub Actions job-log inspection for failures.
- [x] Require acceptance criteria to be checked individually and preserve evidence in the PR template.
- [x] Align the runbook with repository branch protections and auto-merge policy; actual independent-approval enforcement remains blocked by issue #36.

**Exit gate:** No PR is considered ready from a green summary alone; spec review, independent review and fresh verification evidence are recorded.

## Phase 4 — Durable project memory

**Goal:** Make future work better informed without accumulating noisy or unsafe agent memory.

**Files:**
- Modify: `AGENTS.md` only for validated repository-wide rules
- Modify: `docs/DEVELOPMENT_TOOLKIT.md` for reviewed tooling decisions
- Create: numbered ADRs for settled architecture decisions
- Use: feature specs, plans, tests, issues and PRs as primary records

- [x] Define memory categories and their canonical storage locations in the workflow runbook.
- [x] Define a promotion checklist: source, date/version, scope, confidence/status, owner and staleness trigger.
- [x] Map decisions to ADRs, behavior to tests, workflow steps to plans and durable lessons to concise instructions.
- [x] Prohibit secrets, personal data, private conversation dumps, hidden reasoning and unverified claims.
- [x] Add a review process for stale, contradicted, duplicated or superseded memories.
- [ ] Test memory retrieval in a genuinely fresh session; not claimed complete in this GitHub-connected session.
- [x] Prefer links to authoritative records rather than copying the same facts into multiple documents.

**Exit gate:** A fresh session can reconstruct task intent, decisions, constraints and next steps from versioned records, with provenance and no private reasoning transcript.

## Phase 5 — Retrospective and continuous improvement

**Goal:** Convert repeated failures and friction into durable engineering improvements.

**Files:**
- Modify: `AGENTS.md`, relevant docs, test fixtures or CI only when supported by evidence
- Create: concise retrospective notes for material milestones when needed

- [x] Run a short retrospective after this coherent milestone and record it in `docs/superpowers/reviews/2026-12-02-autonomous-development-retro.md`.
- [x] Classify observed causes and friction in the milestone retrospective.
- [ ] Convert reproducible failures into regression tests or deterministic CI checks.
- [x] Convert validated judgment lessons into the workflow runbook and retain the existing specialist-skill selection policy.
- [ ] Remove obsolete or duplicate instructions/checks when evidence shows they no longer serve a purpose.
- [ ] Track whether each improvement reduces repeat incidents without lowering quality.
- [x] Feed the independent-review enforcement gap into GitHub issue #36 and retain other open gaps in the plan.

**Exit gate:** Each recurring failure class has an owner and a prevention mechanism; the process itself is periodically reviewed.

## Phase 6 — Bounded autonomous orchestration

**Goal:** Connect the proven stages into a resumable loop with explicit policy enforcement.

**Files:**
- Determine after Phase 0–5:
  - Create: minimal orchestration contracts/state model only if required
  - Modify: GitHub Actions and approved automation entrypoints
  - Create: workflow evaluation fixtures and replay tests
  - Update: `docs/DEVELOPMENT_TOOLKIT.md` with adoption evidence

- [ ] Compare a lightweight GitHub/CI-driven workflow with maintained orchestration candidates; include no-new-runtime as the baseline.
- [ ] Build a proof of concept only for a measured gap (e.g. durable multi-step resumption, safe parallel task frontier or tool permission enforcement).
- [ ] Evaluate exact versions, licences, maintenance, security, data egress, permissions, cost, observability, replayability and cancellation.
- [ ] Model lifecycle states and legal transitions; make every stage idempotent or safely resumable.
- [ ] Persist run ID, task/PR references, stage, attempt, actor/tool, timestamps, evidence references, approval state and stop reason.
- [ ] Enforce allowlisted tools, scoped credentials, least privilege, bounded time/cost/retries and cancellation.
- [ ] Keep independent review and CI as hard gates; orchestration must not be able to mark its own failed checks as successful.
- [ ] Add fault-injection tests for process restart, duplicate delivery, partial stage completion, stale branch head, revoked credentials and reviewer rejection.
- [ ] Run in observe-only mode first, then limited opt-in pilot; expand autonomy only after measured success.

**Exit gate:** The loop can resume after interruption, explain every action from its audit record, stop safely at approval boundaries and demonstrate that retries cannot duplicate side effects.

## Phase 7 — Controlled continuous operation

**Goal:** Operate the lifecycle continuously without turning the agent into an unrestricted repository administrator.

- [ ] Select eligible tasks from the approved backlog using deterministic readiness and risk rules.
- [ ] Run one task per isolated branch/worktree unless dependency analysis proves safe parallelism.
- [ ] Advance tasks automatically through plan, test, implementation, review and verification.
- [ ] Open/update a coherent PR and enable auto-merge only under the repository's documented policy.
- [ ] Wait for required checks and review; respond to actionable failures with diagnosis rather than blind retries.
- [ ] Record verified decisions and lessons, then run the improvement review.
- [ ] Re-evaluate backlog priority and start the next eligible task only when resource budgets and policy gates permit.
- [ ] Produce a concise run report with completed work, evidence, blocked tasks, outstanding approvals and next action.

**Exit gate:** A controlled pilot completes multiple unrelated tasks end-to-end with no policy bypass, no duplicate side effects, complete evidence and successful interruption/recovery drills.

---

## Task execution protocol

Every task run follows this invariant:

1. Read repository instructions and task memory.
2. Confirm task readiness and risk tier.
3. Plan and record acceptance criteria.
4. Write a meaningful failing test (or document the narrow exception).
5. Implement the smallest complete change.
6. Run targeted checks and inspect failures.
7. Obtain independent review and remediate findings.
8. Run fresh full verification and inspect actual CI evidence.
9. Update the PR/roadmap and preserve durable decisions.
10. Retrospect, update the prevention mechanism and select the next eligible task.

A stage cannot be skipped by changing a status field. Transitions require attached evidence and policy validation.

## Operational safety model

- **Autonomous:** repository reads, approved research, scoped branch changes, tests, lint/build, independent review requests, PR updates, documentation and eligible auto-merge.
- **Approval-gated:** production deployment, destructive migrations/data operations, external publication, paid services, secret/permission changes and actions outside the tool allowlist.
- **Stop-and-escalate:** missing authorization, ambiguous product decisions, security incidents, unreproducible failures, unresolved Critical/Important review findings or insufficient verification evidence.

## Overall acceptance

- Each lifecycle transition is testable and auditable.
- The workflow resumes safely after interruption.
- The same task/event cannot create duplicate commits, PRs or external side effects.
- No implementation reaches protected integration without independent review and required CI.
- Memory is source-linked, concise, safe and retrievable in a fresh session.
- Retrospectives create measurable prevention improvements.
- The workflow remains independent of any one agent vendor or model provider.

## Verification checkpoint — 2026-12-02 (before the checkpoint reconciliation commit)

- [x] Re-inspect PR #35 head and associated workflow run; run #243 completed with all four required CI jobs successful on `05542c174e9c3fde1bdc4caf77ecc1d011fed95b`.
- [x] Confirm PR #35 review submissions, inline review threads and conversation comments; none were present at this checkpoint.
- [x] Reconcile the PR summary with the exact head and run #243; the PR description now points to this verified checkpoint.
- [ ] Obtain a genuine independent review of exact PR head `05542c174e9c3fde1bdc4caf77ecc1d011fed95b`; this connector session has no independent reviewer subagent.
- [ ] Resolve issue #36's independent-review enforcement decision with owner authorization; no branch protection change is authorized by this plan.
- [ ] Keep PR #35 draft and do not enable auto-merge until independent review and issue #36 governance requirements are resolved.

**Checkpoint evidence:** [GitHub Actions run #243](https://github.com/gurpreetsingh0098/personal-intelligence-ecosystem/actions/runs/46913903479) is associated with the exact HEAD above; all four jobs and their substantive steps completed successfully. Review state was checked through the PR reviews, review-thread and conversation-comment endpoints on 2026-12-02. This checkpoint is historical: the documentation reconciliation commit that records it is a new HEAD and requires its own fresh CI; run #243 does not verify that subsequent commit.
