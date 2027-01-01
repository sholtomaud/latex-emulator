# References and finding literature

Open work on the .bib library, lookups, Zotero search. How these files work: [backlog.md](../backlog.md).

## In progress

- **Finding papers** (#108, ADR 0057). Done: a question in your own words,
  OpenAlex, Crossref and Semantic Scholar searched, ranked by its words or
  screened by the chosen model, and Add to the `.bib` library. The
  index on this device ("Ask your papers"), by words, and by meaning with a
  local embedding server. Add goes to Zotero as well, through the plugin's
  `addItem`. Next: offer `recall_papers` to the assistant and the reviewer
  on the command layer (#92).

- **Related-work radar** (#76, ADR 0058): done.

- **Library access** (#63, ADR 0059). Done: links through the university's
  link resolver and proxy, free copies, Google Scholar. Next: searching a
  library's own catalogue (Primo, EBSCO, WorldCat), one vendor at a time;
  each needs a library willing to share its endpoint and key, and a check
  that it answers a web page. The addresses could come from an institution's
  policy file (#68).

## Deferred follow-ups

- Duplicates across two `.bib` files are not merged or reported (ADR 0100).

- Library access: try a real resolver and EZproxy, and check in a real
  browser that Unpaywall answers a web page.

- Related work: check DataCite's search in a real browser; compare with the
  author's own zettels; look in the feeds of #80 first.

- Finding papers: OpenAlex and Semantic Scholar have only been mocked (the
  development sandbox can't reach them). Check in a real browser that both
  let a web page read their answers. A remembered OpenAlex key (the vault).
- The index: try it with a real `llama-server --embedding` (mocked so far),
  and move the search into a worker if large libraries make it slow.

- Zotero (ADR 0009): collections, more than 25 results, two-way sync; still
  to verify by hand: the live doi.org lookup. Zotero on this computer was
  checked against a real Zotero: Zotero refuses requests from web pages, and
  the app now says so. Revisit if Zotero adds a way for web pages to opt in.

## For AGENTS.md

- §5: `src/components/bib-editor/` (a `.bib` file's text, to edit) and
  `src/components/bib-duplicates/` (works a file has twice, to merge), ADR 0100.
- §14, step 6: ✅ A work is added once, whatever its key; duplicates are merged and
  their old keys go on working; `.bib` files can be edited in the app (ADR 0100).
- §5: `src/literature/` (finding papers, ADR 0057: the indexes, ranking and
  screening, pure and tested, and its browser wiring) and
  `src/components/literature-search/` (Find papers, in References), and
  `src/components/paper-recall/` (Ask your papers) and
  `src/components/related-work/` (Related work, ADR 0058),
  `src/components/full-text/` and `src/components/access-links/` (ADR 0059).
- §14, step 7: ✅ Full text through the university library, free copies and
  Google Scholar links (ADR 0059).
- §14, step 6: ✅ Find papers by asking a question (ADR 0057).
