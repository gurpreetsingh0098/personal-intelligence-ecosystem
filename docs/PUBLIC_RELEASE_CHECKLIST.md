# Public-release preparation checklist

**Baseline review:** 2026-11-30  
**Selected project license:** MIT  
**Repository:** `gurpreetsingh0098/personal-intelligence-ecosystem`  
**Current visibility:** Private. This checklist and its preparation PR do not change repository visibility.

This is a release gate, not a statement that PIE is currently ready for public distribution. Complete each item and review the final state immediately before making the repository public.

## Release decisions

- [x] Project-owned source and documentation: MIT; see [LICENSE](../LICENSE).
- [x] Historical author-email correction selected.
- [ ] Rewrite and verify all published Git refs before public visibility.
- [ ] Enable and verify private vulnerability reporting.
- [ ] Configure default-branch protections and public security features.
- [ ] Resolve all open PRs and stale branch references.
- [ ] Obtain a successful final CI run on the exact release commit.

## Audit baseline and limits

The initial repository review found:

- 118 tracked files on `main`, 17 branch references (16 non-main), and no tags at the review date.
- All 17 branches were reported as unprotected by the branch listing.
- PR #13 (`docs/development-skill-toolkit`) remained open; it must be merged, closed or deliberately ported before a history rewrite.
- A common-pattern scan found no recognized private-key headers, GitHub/AWS/Google/Stripe/Slack tokens, JWTs or obvious literal credential assignments in the current files and the 111 commits reachable from `main`.
- No committed `.env`, database, backup, archive, key or certificate files were found in the current tree or the checked branch trees.
- Selected retained Actions logs/artifacts were reviewed without finding those patterns.

This was a targeted API-based audit, not a complete secret-scanning engine or a review of every Actions log, every PR conversation, every external fork or every collaborator clone. Before public release, run GitHub secret scanning/push protection (where available) and a dedicated local history scanner against the final mirror. Review any alert manually; do not publish a repository based solely on a clean pattern scan.

## 1. License and project ownership

- [x] Add the MIT license and a copyright notice for the repository owner.
- [x] State the scope of the repository license in the README and open-source adoption policy.
- [ ] Confirm that the copyright notice reflects the rights holder's preferred legal name.
- [ ] Review all third-party dependencies, container images, models/weights, datasets, sample media and externally supplied assets for license/redistribution obligations. MIT on this repository does not relicense third-party materials.
- [ ] Decide whether a trademark/name review or brand disclaimer is needed before public promotion.

## 2. Rewrite historical commit email

A personal Gmail address appears in historical author/committer metadata. Updating the GitHub email-privacy setting protects future commits but does not alter existing commit objects. GitHub's instructions explain that historical commits retain their original email unless history is rewritten: [Setting your commit email address](https://docs.github.com/en/account-and-profile/how-tos/email-preferences/setting-your-commit-email-address).

**Do not run the rewrite while contributors are pushing, and do not publish the repository before completing it.**

1. Resolve all open pull requests first. GitHub warns that a history rewrite changes commit SHAs, can invalidate PR diffs/comments and signatures, and should be coordinated with collaborators. PR #13 was open at the audit baseline.
2. Review the current branch list. Decide which completed/stale branches should be deleted and which active branches must be retained. The mirror helper rewrites all branch and tag refs it fetches; it does not decide which branches are safe to discard.
3. In GitHub **Settings → Emails**, enable **Keep my email addresses private** and copy the exact GitHub-provided `noreply` address. Do not guess its format. Set that address for future local commits with `git config user.email "YOUR_GITHUB_NOREPLY_EMAIL"`.
4. Take a verified backup of the remote repository and record the exact branch/tag/ref inventory. Ask collaborators to stop pushing and preserve any unmerged work.
5. Install Git and `git-filter-repo` locally. Use a fresh working directory and run:

   ```powershell
   .\scripts\release\prepare-public-history-rewrite.ps1
   ```

   The helper prompts for the old email and the exact GitHub noreply email, creates a disposable mirror clone, writes the mailmap outside the repository, rewrites author/committer/tagger metadata, verifies the old address no longer appears in author/committer metadata and confirms the fetched ref names are unchanged. It deletes the temporary mailmap when it exits.
6. Inspect the rewritten history, the generated `refs-before.txt`, `refs-after.txt`, `filter-repo-output.txt` and `rewrite-report.txt`. The helper does **not** push, force-update, delete or otherwise mutate any GitHub ref. Do not push until the rewritten mirror has been independently reviewed and the owner explicitly approves the cutover.
7. During the separately approved cutover, update all intended branch/tag refs together. GitHub's `refs/pull/*` references are read-only; a mirror push can report failures for these refs. Follow GitHub's current guidance if old cached commit views or PR references still expose the old email. GitHub Support's removal process is intended for qualifying sensitive-data cases and does not guarantee removal of ordinary personal email history. Do not assume that a force-push alone purges every cached view.
8. Ask every collaborator with an old clone to discard/reclone or follow a coordinated cleanup procedure. An old clone can reintroduce the old history if pushed after the rewrite.
9. Recreate any PRs that were closed for the rewrite using the rewritten branch history. Re-run all checks because every rewritten commit receives a new SHA.

The helper deliberately stops before the irreversible remote update. See [GitHub's history-rewrite guidance](https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/removing-sensitive-data-from-a-repository) and the [git-filter-repo documentation](https://github.com/newren/git-filter-repo).

## 3. Resolve repository refs and open work

- [ ] Review the 16 non-main branches listed at the audit baseline; delete branches only after confirming their work is merged or intentionally abandoned.
- [ ] Resolve PR #13 and any new open PRs before the history rewrite.
- [ ] Confirm no unmerged commits or contributor work will be lost.
- [ ] Review tags (none were present at the audit baseline) and release artifacts.
- [ ] After the rewrite, compare the remote branch/tag list with the reviewed local mirror before public visibility.

## 4. GitHub repository settings

These are repository settings, not changes that a PR can safely configure:

- [ ] Protect `main`: require pull requests, require the four core CI jobs below, block force pushes and branch deletion, and set bypass rules intentionally for the solo maintainer workflow.
- [ ] Enable private vulnerability reporting under **Settings → Security → Advanced Security** and verify the reporting form is available. A `SECURITY.md` file does not enable this setting.
- [ ] Enable Dependabot alerts and security updates, dependency graph, secret scanning and push protection where available for the repository/plan.
- [ ] Enable code scanning (for example, CodeQL) after reviewing its language coverage and results.
- [ ] In **Settings → Actions → General**, restrict allowed actions to those needed and require full-length commit-SHA pins where supported.
- [ ] Review repository collaborators, deploy keys, webhooks, GitHub Apps, environments, secrets and variables. Remove anything not intended for the public project.
- [ ] Confirm default branch is `main`, README is complete, and issue/PR templates or community documents match the project's support capacity.

Recommended required CI checks from the current workflow:

- `TypeScript — lint, format, typecheck and build`
- `Python processor — Ruff and tests`
- `Docker Compose — image build and application smoke test`
- `Asset storage — Windows filesystem regression tests`

Do not require the path-filtered Infrastructure POC workflow as a universal merge gate unless the change actually affects that infrastructure.

## 5. Code and product readiness

- [ ] Correct all roadmap/README statements that have become stale.
- [ ] Run and inspect lint, formatting, typecheck, build, API integration, Python and Docker tests on the final release commit.
- [ ] Run a Windows/NTFS test pass for filesystem-sensitive changes.
- [ ] Review deployment docs: the application is **not** approved for direct public-internet exposure because authentication, authorization, quotas and abuse controls are not implemented.
- [ ] Verify no local databases, original media, screenshots, logs, generated outputs, secrets or customer/personal data are included in the release.
- [ ] Confirm backup/restore procedures and the limits of the current local-first security model are clearly documented.

## 6. Final visibility change

Only after all critical items above are checked:

1. Record the exact final main SHA and successful CI run.
2. Re-open the repository's Settings → General → Danger Zone page and confirm the selected repository.
3. Change visibility from private to public only with the owner's explicit final approval.
4. Immediately verify the repository landing page, Actions history, commit author metadata, branch list, security reporting form and license as a public visitor.
5. If the old email is still available through a commit URL, closed PR diff or cache, stop promotion and follow GitHub Support's process. A rewrite cannot remove copies held by forks or old local clones.

**This PR does not change repository visibility and does not execute the history rewrite.**
