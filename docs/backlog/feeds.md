# Public feeds, alerts and the direction advisor

Open work on the data collected by GitHub Actions and what uses it. How these files work: [backlog.md](../backlog.md).

## In progress

- **Public feeds** (#80, ADR 0068): the format, the nightly collection and
  the matching are done, with Grants.gov as the first source.

- **Alerts for funding and tenders** (#79, ADR 0068): done, with Grants.gov,
  the EU portal, TED and Find a Tender.

- **Direction advisor** (#81, ADR 0068): done: momentum, crowded and gaining
  topics, other fields, journals, funders, open calls, consultations and
  spin-out signs.

## Deferred follow-ups

- Direction: open challenges and benchmarks, and industry problems, need a
  source; citations by year; adding a journal straight to a paper's list of
  next journals; the EU's consultations.
- Alerts: put a deadline into a paper's record in Submissions; a calendar
  file; keywords suggested by the chosen model; tenders outside research and
  development; push messages, which need tier 2 of ADR 0068.

- Ask UKRI and the Australian Department of Finance whether their
  opportunities may be listed (ADR 0068 says why they aren't).
- SAM.gov needs a key, as a repository secret.
- Other feeds: retraction lists, new papers by field for the related-work
  radar, changes in journals' and funders' rules.

## For AGENTS.md

- §5: `src/feeds/` is the public feeds' format, matching on the device
  (pure, tested) and, in `collect/`, the collectors GitHub Actions runs
  (ADR 0068).
- §5: `src/alerts/` matches the feeds with the open document's keywords (pure,
  tested), and its browser wiring; `alerts-panel/` is Funding and tenders in
  the Career view.
- §5: `src/direction/` counts where a topic is going in OpenAlex and puts it
  together with the feeds (pure, tested), and its browser wiring;
  `direction-panel/` is Where this work could matter in the Career view.
- §14: a direction advisor in the Career view (ADR 0068).
- §14: alerts for funding and tenders in the Career view (ADR 0068).
- §10, GitHub Actions: `feeds.yml` collects the public feeds; `deploy.yml`
  calls it, runs once a day for them, and publishes them at
  `/latex-emulator/feeds/`. `e2e/support/feeds/` stands in for them locally.
- §11: the service worker also leaves `feeds/` to the network.
- `docs/backlog.md`: a row for `feeds.md`, lane J, ADR 0068.
