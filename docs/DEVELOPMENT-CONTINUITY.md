# Persistent Development Continuity Protocol

**Status:** Mandatory repository workflow for autonomous and assisted development.
**Purpose:** Make project progress durable across long tasks, context limits, interrupted tool calls and new conversations.

## Invocation and one-line command

When a user says **“use the Persistent Development Continuity Protocol”**, **“continue with the saved continuity protocol”**, or an equivalent short instruction, follow this document without asking the user to repeat the rules.

Reusable command:

> Use the Persistent Development Continuity Protocol: read `docs/DEVELOPMENT-CONTINUITY.md` and `docs/DEVELOPMENT-CHECKPOINT.md`, reconcile them against the live GitHub state and the canonical roadmap, then continue autonomously from the highest-priority incomplete task.

## Core principle

**Conversation history is temporary; repository state is the durable source of truth.** A conversation ending, a context-limit notification, a missing assistant response or a new-chat transition is not evidence that a task completed, failed or was rolled back. Determine status from actual files, commits, branches, pull requests, issue state, workflow runs and verified test results.

## Sources of truth

1. **Repository instructions:** Root and nested `AGENTS.md` files, plus the project-specific constraints they reference.
2. **Current checkpoint:** `docs/DEVELOPMENT-CHECKPOINT.md`. This is the concise recovery pointer for the latest known state, not a replacement for the roadmap or Git history.
3. **Canonical roadmap:** The project-specific roadmap identified below. It owns priorities, phases, dependencies and planned work.
4. **GitHub evidence:** Live branch heads, commits, pull requests, reviews, issues and GitHub Actions runs. These establish what was actually persisted and verified.
5. **Conversation:** Useful context for intent and recent decisions, but never the only record of progress.

## Repository-specific sources of truth

- `AGENTS.md` and applicable nested `AGENTS.md` files define mandatory repository rules.
- `docs/ROADMAP.md` is the canonical phase and priority register. Follow its linked issues, ADRs and design documents for detailed acceptance criteria; do not create competing plans.
- `docs/DEVELOPMENT_TOOLKIT.md`, `docs/OPEN_SOURCE_ADOPTION.md`, architecture/data-model/security documents and the relevant ADRs govern specialist workflow and architecture decisions.
- For ChatGPT Projects, also follow `.development/chatgpt/PROJECT-INSTRUCTIONS.md`. The project instructions are a host-level convenience; this file and `AGENTS.md` remain in the repository.

Do not create a second roadmap or a parallel work log when existing commits, PRs, issue history and the checkpoint already provide the required evidence. Add concise lessons to the repository's existing recurring-errors or engineering-notes mechanism when one exists.

## Mandatory start / resume procedure

At the beginning of every new task, continuation prompt or new conversation:

1. Inspect the live repository, default branch, current branch/ref, latest commit(s), relevant changed files and any visible working-tree state. Never assume the working tree is clean when the environment cannot expose it.
2. Read this protocol, the latest checkpoint, root and applicable nested `AGENTS.md` files, and the canonical roadmap. Read the relevant ADRs, product/design docs, skills and test instructions before touching their areas.
3. Query live GitHub state for related open PRs, branches, issues and latest-head checks. Compare PR head SHAs with current branches; do not duplicate work already underway.
4. Reconcile documentation with GitHub. A stale checkpoint is a lead to investigate, not proof. Correct it using evidence before proceeding.
5. Identify the highest-priority actionable incomplete task that is already authorized by the roadmap and user direction. Preserve dependencies and existing user decisions. Do not ask routine questions already answered by repository documentation.
6. Select the relevant project skills/toolkit guidance and use only the specialist skills that materially help. Do not load or execute an entire skill library indiscriminately.

## Execution procedure

- Plan work as small, independently reviewable and verifiable units with explicit acceptance criteria.
- Follow the repository's branch, pull-request, review, auto-merge and branch-protection rules. Do not bypass required checks or reviews.
- Continue an existing issue/PR/branch when it is the correct home for the task. Use a new branch/PR only for a genuinely separate unit.
- Make changes in coherent batches. Avoid commits that exist only to make activity visible; checkpoint documentation should normally be updated with the same coherent change.
- Test the narrowest relevant behavior first, then required broader checks. Inspect actual CI logs and fix root causes. A successful build alone is not proof of runtime, accessibility or visual acceptance.
- For every command or remote operation, distinguish requested, started, completed, failed and unknown. Verify outcomes using returned tool results or a subsequent read of GitHub state. A timeout or missing response is **unknown**, not success.
- Never claim local commands, browser sessions, local Git hooks, tests or visual review ran unless the environment actually executed them. Clearly mark human-only checks as not run when appropriate.
- Protect user data, credentials, production systems, original files and irreversible operations according to repository policy. Pause for material destructive/data-loss risks, missing permissions or a genuine product decision; do not pause for routine implementation choices already covered by the plan.

## Pull request lifecycle and GitHub auto-merge

**GitHub auto-merge is the default merge mechanism for every eligible PR.** The agent owns preparing and verifying the PR; GitHub owns enforcing repository branch protection and deciding when it can merge.

### Prepare a PR for auto-merge

Before enabling auto-merge:

1. Confirm the PR is linked to the intended issue/milestone, remains within one coherent scope, and satisfies its implementation acceptance criteria.
2. Review the complete diff against the target branch, including generated files, migrations, dependency/lockfile changes, security boundaries and documentation. Resolve implementation defects and all submitted review findings; do not hide or dismiss substantive feedback.
3. Run the relevant local checks that are available, then inspect GitHub Actions for the **exact current PR head SHA**. The required checks must have been triggered for that SHA; every completed required check must pass. Pending/running checks are allowed because GitHub auto-merge can wait for them. Any failed, cancelled, missing or stale required check is a blocker that must be resolved or explicitly explained before proceeding.
4. Confirm the PR is no longer a draft, has no unresolved change requests or review conversations, and has no known implementation/security blocker. If independent approval is required by repository policy or the issue, request an eligible reviewer where possible; **do not wait for that approval before enabling auto-merge** when GitHub can enforce the pending approval as a merge requirement. Never self-approve or treat the author's review as independent.
5. Confirm the branch is eligible under current repository rules and that the intended merge method is supported. Do not assume or change repository merge preferences.

### Enable and verify auto-merge

- Once implementation is complete, the full diff has been reviewed, author-side defects and existing review findings are resolved, the PR is ready (not draft), and exact-head required checks have started with no failures, enable GitHub auto-merge on the existing PR. Do not wait for a separate user prompt for this routine, non-destructive step when repository policy and permissions allow it.
- Do not wait for all required checks or independent approvals to finish if they are the only remaining gates and GitHub can safely retain the auto-merge request. This is the intended use of auto-merge: GitHub waits for and enforces those requirements.
- Required approvals, status checks, up-to-date branch requirements, resolved conversations, merge-queue rules and other branch protections remain mandatory. Auto-merge is a request to merge **when GitHub's rules are satisfied**, not permission to bypass them.
- Immediately read the PR back from GitHub and verify that auto-merge was accepted. Record whether it is enabled and waiting on checks/reviews/queue, queued, disabled, or already merged. A tool-call success alone is not sufficient evidence.
- If GitHub reports the PR is already in `clean status` and rejects auto-merge because no requirement is pending, do not force an immediate merge. Record that auto-merge is unnecessary/unavailable for the current state, leave the PR unmerged, and ask the repository owner for explicit authorization before an immediate merge. Do not invent or add artificial branch-protection gates solely to make auto-merge accept the request.
- After any new commit, review request, failing check, branch-protection change or other material blocker, reconcile the PR and latest-head checks again. Resolve requested changes before allowing the PR to proceed; do not treat stale green checks as current verification.
- Once GitHub reports the PR merged, verify the merge commit/target branch and the resulting required checks before marking the work **MERGED — VERIFIED**.

### When auto-merge cannot be used

- If auto-merge is disabled or unavailable due to repository configuration, permissions or policy, inspect and report the exact GitHub setting/blocker. Ask for only the minimum repository-level change needed to enable the approved workflow.
- Never silently replace auto-merge with an immediate merge. Use an immediate merge only when the user explicitly requests it or separately authorizes that alternative after the blocker is explained.
- Never bypass required checks, approvals, review conversations, merge queue or branch protection, even if the user asks for a routine autonomous continuation.

## Checkpoint requirements

Update `docs/DEVELOPMENT-CHECKPOINT.md`:

- after every coherent implementation or verification unit;
- whenever the active task, branch, PR, commit, blocker or test status materially changes;
- immediately after resolving a failure or deciding that work is blocked;
- before ending a substantial work session or when a context-limit warning appears likely.

A checkpoint must state facts, not optimism. Include:

- snapshot date/time and repository/default branch;
- active task and exact status;
- branch name and latest relevant commit SHA;
- PR/issue links and their live status, when applicable;
- files or modules changed in the current unit;
- tests/checks actually run, with pass/fail/pending and links to CI runs where available;
- human-only checks not run;
- blockers, risks, dependencies and user decisions still required;
- the exact next action, including the relevant roadmap/issue.

Keep the checkpoint concise. Replace stale current-state fields instead of accumulating contradictory status. Historical evidence belongs in Git commits, PRs, issue comments or the existing project log.

### Required status vocabulary

Use precise states and do not collapse them into a generic “done”:

- **NOT STARTED** — no implementation has begun.
- **IN PROGRESS** — work is underway; list what is and is not complete.
- **IMPLEMENTED — UNVERIFIED** — changes exist, but required checks have not passed.
- **VERIFIED — NOT MERGED** — relevant checks passed for the exact PR head; integration is still pending.
- **MERGED — VERIFIED** — change is merged and the required latest-head checks were confirmed.
- **BLOCKED** — progress cannot safely continue; explain the evidence and unblock condition.
- **UNKNOWN — RECONCILE** — the last operation or environment state cannot be confirmed; inspect GitHub before acting.

## Conversation limits and interruptions

- A maximum-conversation-length notice means only that the conversation cannot continue. It does **not** mean 100% completion, total loss or a confirmed abort.
- If a limit is approaching, stop starting new work, finish or safely stop the current operation, write the checkpoint and persist coherent changes. Do not rush an unreviewed change merely to reach a commit.
- If the conversation ends unexpectedly before a checkpoint is written, the next agent must reconstruct from live GitHub state and the last durable checkpoint. Check commits, PR branches, changed files, issues and Actions. Treat unfinished operations as **UNKNOWN — RECONCILE** until verified.
- Do not promise background work or automatic continuation after a chat ends. A new conversation must actively resume using this protocol.

### Response-stream interruption and recovery

A browser or transport warning such as “Connection interrupted. Waiting for the complete answer” describes delivery of the assistant's response; by itself, it does not establish whether the task finished, whether a tool call ran, or whether a GitHub mutation persisted.

When this happens:

1. **Do not blindly replay the prompt or the last action.** Let the client attempt to reconnect. If the response remains stuck, stop the stalled generation or refresh/reopen the conversation as appropriate.
2. **Reconcile before retrying writes.** Treat every remote operation whose result was not received as **UNKNOWN — RECONCILE**. Read back the relevant branch head, commit history, file contents, PR/issue state, reviews and Actions runs. This includes file/branch creation or updates, comments, PR creation, auto-merge changes and merges.
3. **Classify the outcome from GitHub evidence.** Mark the operation completed only when the expected state is visible; mark it failed only when GitHub confirms failure or the expected state is absent after a reliable read. Retry only after confirming that the intended change did not occur. Never create duplicate commits, branches, PRs or comments because a response was lost.
4. **Resume from durable state.** Read the latest checkpoint and reconcile it against live GitHub before continuing. Use the conversation for intent, not as proof of execution. In a new chat, invoke the reusable continuity command rather than reconstructing a long task from memory.
5. **Keep work interruption-tolerant.** Divide long tasks into small, independently verifiable units. Send concise progress updates at meaningful milestones, persist coherent changes and update the checkpoint before a likely context/session limit. Keep completion reports focused on exact verified outcomes and the next action.

A missing response, timeout or disconnected stream is never equivalent to a failed operation. Verify first; then resume the highest-priority incomplete task.

## Completion report

At the end of each substantial work unit, report:

1. what changed and the relevant paths;
2. exact branch, commit and PR state;
3. tests/checks actually executed and their results;
4. what remains unverified or blocked;
5. the next concrete action.

A task is complete only when its repository-defined acceptance criteria are met and the checkpoint reflects the verified state. Never equate “implemented”, “verified”, “merged” and “fully accepted”.
