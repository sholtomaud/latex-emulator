# 0042: Agentic-uplift: auditing how agents work here

Status: accepted (phases 1 and 2). Issue: #93.

## Context

Coding agents write most of this repository, several at a time. What keeps
that safe is the test suite, CI and the rules in AGENTS.md, and nothing
checked those themselves: an action's tag could be moved under us, a
dependency's install script could run in CI, and an agent could weaken a test
unnoticed. [agentic-uplift](https://github.com/sholtomaud/agentic-uplift) is
the maintainer's own tool that audits a repository for this. On 28 December
2026 its offline audit gave 43%: 6 of 26 checks passed.

## Decision

Adopt it in phases, each useful alone.

**Phase 1: the audit, and what it found that is cheap to fix.**

- `uplift.yml` runs the audit on each deploy, every six hours and on request. It can only read, and its report is the run's artifact.
- Actions are pinned to commits, at the versions their tags pointed to, so
  nothing else changes. Update one by changing the commit and the version in
  its comment together. agentic-uplift has no release, so its pin is a commit
  on its `main`.
- `ci.yml` may only read the repository, and checkouts don't leave a token
  behind for later steps. `visual-baselines.yml` keeps its token to push.
- `.npmrc` turns install scripts off. Only `fsevents`, optional and for
  macOS, has one. This also turns off `pre`/`post` scripts around
  `npm run`; we have none, and shouldn't add any.
- CODEOWNERS names what decides whether tests can be trusted: workflows, the
  test settings, the visual baselines and the pdflatex references.
- Issue forms and a pull request template.

**Phase 2: the cockpit at `/latex-emulator/uplift/`.**

- A repository has one Pages site, and `deploy.yml` owns ours, so
  agentic-uplift's own deploy would replace the app. Instead `deploy.yml`
  calls `uplift.yml`, and the build copies its report into the site
  (`UPLIFT_DIR` in `scripts/build-pages.sh`).
- The audit runs in a job of its own, so the third-party code never runs
  beside the build of the app. If it fails, the app still deploys, and the
  check of the live site fails because the cockpit is missing.
- `public/sw.js` leaves `uplift/` to the network. Otherwise anyone who has
  the app installed would get the editor at that address, or old figures.
- The published figures change on each deploy, not every six hours. Newer
  ones are in the scheduled run's artifact. Refreshing the page itself would
  mean redeploying the app four times a day.

**Not adopted:**

- *Socket Firewall on installs.* The Socket GitHub App already reviews
  dependencies on every PR. A second third-party tool in six jobs adds
  little (AGENTS.md §2).
- *The resolve gate*, until an autonomous agent workflow runs here.
- *A budget figure.* It is the maintainer's to set.

**Phase 3, sealing the tests** (`proof-lock.json`, the gate on PRs, the hooks
and a branch ruleset), waits for a decision on what to seal.

## Consequences

- Pinned actions no longer update themselves, security fixes included. The
  audit doesn't report a stale pin.
- The cockpit is public, like the repository: its issue, pull request and CI
  figures, and estimates of what agents' work costs.
- It shares the app's origin, so its scripts could read the documents stored
  there, as any `sholtomaud.github.io` page can (ADR 0019). Read the changes
  in agentic-uplift before moving its pin.
- An installed app must pick up this release before `uplift/` opens for it.
- The audit reports; it never fails a PR.
- CODEOWNERS asks for a review but can't block a merge without a ruleset on
  `main`.
