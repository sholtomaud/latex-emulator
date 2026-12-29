# Public feeds, alerts and the direction advisor

Open work on the data collected by GitHub Actions and what uses it. How these files work: [backlog.md](../backlog.md).

## In progress

- **Public feeds** (#80, ADR 0068): the format, the nightly collection and
  the matching are done, with Grants.gov as the first source.

## Deferred follow-ups

- Ask UKRI and the Australian Department of Finance whether their
  opportunities may be listed (ADR 0068 says why they aren't).
- SAM.gov needs a key, as a repository secret.
- Other feeds: retraction lists, new papers by field for the related-work
  radar, changes in journals' and funders' rules.

## For AGENTS.md

- §5: `src/feeds/` is the public feeds' format, matching on the device
  (pure, tested) and, in `collect/`, the collectors GitHub Actions runs
  (ADR 0068).
- §10, GitHub Actions: `feeds.yml` collects the public feeds; `deploy.yml`
  calls it, runs once a day for them, and publishes them at
  `/latex-emulator/feeds/`. `e2e/support/feeds/` stands in for them locally.
- §11: the service worker also leaves `feeds/` to the network.
- `docs/backlog.md`: a row for `feeds.md`, lane J, ADR 0068.
