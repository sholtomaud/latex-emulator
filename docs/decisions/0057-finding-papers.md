# 0057: Finding papers by asking a question

Status: accepted (December 2026, #108).

## Context

References could be added by DOI or from Zotero, so the author had to know
the paper already. The first step of writing is finding it. There is no
backend, so whatever is searched must answer a web page directly.

## Decision

- **Three open indexes, asked at once:** OpenAlex, Crossref and Semantic
  Scholar (`src/literature/indexes.ts`). One that is down, busy or refuses
  is named in the result and doesn't stop the others.
  - OpenAlex answers without a key for a small daily budget. A free key can
    be entered; it is kept for the session only, like the zotero.org key.
  - Crossref's public pool allows one request a second and one at a time,
    so it, and Semantic Scholar's shared pool, get one search per question.
  - **arXiv is not asked itself:** it stopped sending CORS headers on
    purpose, so a page can't read its API. OpenAlex and Semantic Scholar
    index it.
  - Google Scholar has no API.
- **One list.** A work is the same if the DOI is, or the title and first
  author are (a preprint and its article; the article's DOI is kept). The
  lists are joined by reciprocal rank fusion, as the indexes' own scores
  can't be compared.
- **It works without a model.** The question's keywords are searched for, and
  papers ranked by how many of its words their title and abstract cover.
- **With a model, two calls:** one words two or three searches, one judges up
  to 24 papers from their title and abstract, giving each a relevance and a
  one-sentence reason. Those of 50 or more, at most ten, are the short list;
  the rest is one click away, never dropped. The model is the chat's, has no
  tools, and never sees the document. If it fails, the ranking by words
  stands and the reason is shown.
- **Add looks the DOI up at doi.org** (ADR 0008), whose record is more
  complete than an index's. Only a paper without a DOI is made from the
  index's record, and the app says to check it. It goes to the document's
  first `.bib` file in the library.
- **CSP:** `connect-src` gains `https://api.openalex.org` and
  `https://api.semanticscholar.org`.
- A retracted work (OpenAlex's flag) is marked and put last.

## Consequences

- Checked live: Crossref's request, answer and CORS headers. **Not checked
  live:** OpenAlex and Semantic Scholar, which the development sandbox can't
  reach. Whether Semantic Scholar lets a web page read its answers is not
  documented. If it doesn't, each search says it couldn't be reached, and it
  should be removed.
- The relevance is a judgement from an abstract. It orders reading; it says
  nothing of a paper's quality.
- Semantic Scholar's shared pool is often busy, so its line in the status
  will be common.
