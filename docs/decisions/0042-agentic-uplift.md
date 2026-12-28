# 0042: Agentic-uplift: auditing how agents work here

Status: accepted (phase 1). Issue: #93.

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

- `uplift.yml` runs the audit on each push to `main`, every six hours and on
  request. It can only read, and its report is the run's artifact.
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
- The audit reports; it never fails a PR.
- CODEOWNERS asks for a review but can't block a merge without a ruleset on
  `main`.
