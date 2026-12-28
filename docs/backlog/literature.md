# References and finding literature

Open work on the .bib library, lookups, Zotero search. How these files work: [backlog.md](../backlog.md).

## In progress

- **Finding papers** (#108, ADR 0057). Done: a question in your own words,
  OpenAlex, Crossref and Semantic Scholar searched, ranked by its words or
  screened by the chosen model, and Add to the `.bib` library. Next: the
  index on this device; Add to Zotero as well, through the plugin's
  `addItem` (#106).

## Deferred follow-ups

- Finding papers: OpenAlex and Semantic Scholar have only been mocked (the
  development sandbox can't reach them). Check in a real browser that both
  let a web page read their answers. A remembered OpenAlex key (the vault).

- Zotero (ADR 0009): collections, more than 25 results, two-way sync; still
  to verify by hand: the live doi.org lookup. Zotero on this computer was
  checked against a real Zotero: Zotero refuses requests from web pages, and
  the app now says so. Revisit if Zotero adds a way for web pages to opt in.

## For AGENTS.md

- §5: `src/literature/` (finding papers, ADR 0057: the indexes, ranking and
  screening, pure and tested, and its browser wiring) and
  `src/components/literature-search/` (Find papers, in References).
- §14, step 6: ✅ Find papers by asking a question (ADR 0057).
