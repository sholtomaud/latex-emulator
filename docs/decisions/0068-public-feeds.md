# 0068: Public feeds from GitHub Actions; a cloud only for institutions

Status: accepted. Issues: #80, #79, #81.

## Context

Alerts for funding and tenders need data from many public sources. Most don't
answer a web page, some are slow, and asking them from the browser would tell
each one what the author works on. The app has no server, and shouldn't get
one for data that is the same for everybody.

## Decision

**Two tiers, told apart by whose data it is.**

**Tier 1: public data, the same for everyone.** GitHub Actions collects it
and publishes static JSON files beside the app, under
`/latex-emulator/feeds/`. The app downloads a whole file and matches it on
the device. The request says that someone opened the alerts, and nothing
about their topic.

- `scripts/collect-feeds.ts` runs the collectors in `src/feeds/collect/`, one
  file per source, with no dependencies. `src/feeds/feed.ts` is the format,
  shared by the collector and the app. Both read every field as untrusted.
- **When.** `feeds.yml` is called by `deploy.yml`, because a repository has
  one Pages site and a deploy replaces all of it. `deploy.yml` therefore also
  runs once a day. The feeds aren't in the service worker's list of files, so
  a day's feeds don't look like a new release of the app.
- **A source that fails** keeps what the published feed had from it, with the
  day it was last read, and the run shows a warning. A source that suddenly
  gives nothing counts as failed. One read in the last 20 hours isn't asked
  again, since every merge deploys.
- **A pull request that changes a collector** runs it on the real sources, and
  the result is the run's artifact. The tests use stand-ins.
- **Freshness is shown.** GitHub can start a scheduled run late, and turns
  schedules off after 60 days without activity in a public repository. The
  app says how old its data is.

**Which sources.** Only an official, documented or openly offered interface,
with terms that allow reuse in a product that may be sold:

| Source | Terms | Used |
| --- | --- | --- |
| Grants.gov | US government work | yes |
| EU Funding & Tenders Portal | CC BY 4.0; the search behind its own pages, with a public key | yes |
| TED | CC BY 4.0 | research and development services only |
| Find a Tender (UK) | Open Government Licence v3.0 | the same |
| US Federal Register, proposed rules | US government work | yes |
| GOV.UK, open consultations | Open Government Licence v3.0 | yes |
| DOAJ's journal list | CC BY-SA 4.0, so our file made from it is too | yes, weekly |
| UKRI funding finder | CC BY-NC-SA 4.0: no commercial use | no, ask UKRI first |
| GrantConnect (Australia) | CC BY 3.0 AU, but its terms bar using it to sell a service or draw visitors, and its feed has no closing dates | no, ask the Department of Finance first |
| SAM.gov | needs a key | not yet |
| EURAXESS | jobs written by third parties, no documented interface | no |

**Tier 2: anything about a person or an institution.** Accounts, push
messages, institutional statistics (#69), sign-in (#103), payments (#70) and
hosted model runners need identity, storage and contracts, so they need a
real cloud. None is built now. When the first institution asks:

- it runs in the institution's own tenant where they have one, otherwise with
  a provider in their region;
- the app keeps working without it, and it is reached only from a build whose
  policy names it (#68);
- it gets its own decision record, with what it stores and for how long.

**Alerts (#79)** are the first use, in the Career view.

- Off until turned on, for each document. The keywords come from the title
  and abstract, are made on the device without a model, and are the
  author's to edit. They stay there: the feeds are matched on the device.
- The best 30 matches, by how rare the matching keywords are in the feeds. A
  match says which keywords it is for, and links to the official page.
- What was listed since the author last looked is marked, and counted on the
  Career icon. That is the alert: the app checks when a document opens.
- "Start" opens a template (ADRs 0049 and 0072) only where one fits the
  funder and scheme. A wrong template would cost more than none.
- The last copy of the feeds is kept for when there is no network.

**The direction advisor (#81)** uses the feeds and OpenAlex, in the Career view.

- It looks only when the author clicks, and sends OpenAlex only the keywords
  in the box: ten counts and one list of journals. Without a key OpenAlex
  allows about ten looks a day, shared by everyone on the same network.
- **Growth is relative.** A topic's papers in the last three complete years
  are compared with the three before, divided by the growth of all of
  OpenAlex. Otherwise nearly every topic would seem to be growing. Under 15%
  either way is steady, and fewer than 15 papers say nothing.
- **Journals** are those with the most papers on the topic. Their fees and
  weeks to publication are what they told DOAJ. No open source has
  acceptance rates, and the panel says so.
- **Policy** is the open consultations and proposed rules that match.
- **Spin-out signs** are the document's own sentences about something made or
  patented, found on the device, with advice to see the technology transfer
  office before publishing.
- **Evidence, not a verdict.** Counts link to the papers behind them, there is
  no overall score, and no model gives an opinion.

## Consequences

- No server to run or secure, and no list of who looks for what.
- Alerts are found when the app is open. Nothing can reach a closed app
  without tier 2.
- A feed must be small enough to download whole, so summaries are shortened
  and tenders limited to a field.
- The app is redeployed daily, with the full CI run before it.
- If the collecting job itself breaks, that deploy has no feeds, and the app
  uses the last copy it has.
- Retraction lists, a daily index of new papers by field (#76) and journal or
  funder rules (#51, #73) can use the same route later.
