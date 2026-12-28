# Repository, CI and hosting

Open work on .github/, AGENTS.md, the docs layout, the service worker and Pages. How these files work: [backlog.md](../backlog.md).

## In progress

- **Agentic-uplift** (#93): phase 1 (an audit report from CI, and the cheap
  fixes it asks for), then phase 2 (the cockpit under `/uplift/`). Phase 3,
  sealing the tests, waits for a decision on which ones. Phase 1 is done
  (ADR 0042). Left to the maintainer: a monthly budget, and a ruleset on
  `main` that requires CI and CODEOWNERS review.

## Deferred follow-ups

- Offline (ADR 0021): if the first visit's ~5.3 MB proves too heavy, cache
  Monaco on first use instead of precaching it; a "Ready to work offline"
  note once the first install completes; the language worker and
  dictionaries join the precache when they exist (automatic: every built
  file is listed).
- Origin (ADR 0019): every `sholtomaud.github.io/*` site shares one
  storage origin, so clearing one clears all, and their scripts can read
  ours. Give the app its own origin (a custom domain for Pages). Data
  doesn't follow a move: announce it and point users to Back up all /
  Restore first.
- Test browser (ADR 0017): run the Playwright container as the image's
  non-root `pwuser` with a seccomp profile that lets Chromium's sandbox
  start; bump Playwright as soon as a release ships a Chromium with the
  current security fixes (`@playwright/test` and `playwright` together).
