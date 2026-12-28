# Backlog

What is **not done yet**, so any session (human or agent) can pick the work
up. AGENTS.md §14 is the roadmap; ADRs in `docs/decisions/` record why things
are the way they are.

The work itself is in [`docs/backlog/`](backlog/), one file per area. Update
an area's file in the same PR that starts, finishes or defers an item, and
leave the other files alone: that is what lets several PRs be open at once
(AGENTS.md §13). This page changes only when an area or a lane is added.

| Area | File | Lane | ADR numbers |
| --- | --- | --- | --- |
| Repository, CI and hosting | [repository.md](backlog/repository.md) | 0 | 0042 |
| The page: rendering, changes, Word | [page.md](backlog/page.md) | A | 0043–0046 |
| Submission, templates and importing | [submission.md](backlog/submission.md) | B | 0047–0049 |
| Checks and the reviewing agent | [quality.md](backlog/quality.md) | C | 0050–0052 |
| The assistant, the Zotero plugin and embedding | [commands.md](backlog/commands.md) | D | 0053–0056 |
| References and finding literature | [literature.md](backlog/literature.md) | E | 0057–0059 |
| Provenance | [provenance.md](backlog/provenance.md) | F | 0060–0062 |
| Journal classes | [classes.md](backlog/classes.md) | I | 0071 onwards |
| Storing documents | [storage.md](backlog/storage.md) | none yet | |

Also reserved: 0063–0064 (lane H, model-led checks), 0065–0067 (G, private
build), 0068 (J, public feeds) and 0069–0070 (K, extensions and zettels).
A lane without a file yet adds one in its first PR.

An area's file has these sections, each left out when empty: **In progress**,
**Next**, **Deferred follow-ups**, and **For AGENTS.md** (what a merged PR
made out of date there, to be moved over by lane 0).
