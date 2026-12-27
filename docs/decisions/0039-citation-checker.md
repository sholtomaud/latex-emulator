# 0039: Checking citations against their sources

Status: accepted (December 2026, #57).

## Context

ADR 0034 checks that a cited work exists. It says nothing of whether the
work supports the sentence citing it, or has since been retracted. The app
has what that needs: the manuscript, the library, and (plugin 0.4.0, ADR 0024) the reader's annotations and the source's text in Zotero.

## Decision

- **On request.** "Check citations" in the Comments view checks the whole
  document, one citation at a time, and can be stopped. Nothing runs, and
  nothing is sent, before the click.
- **Retractions need no model.** Each cited work's DOI is looked up once
  per run at `api.crossref.org` (already in the CSP). A retracted work's
  own record lists its notices in `updated-by`, from the publishers and
  from Retraction Watch. Retractions, withdrawals and removals are
  flagged, and expressions of concern; corrections are not. Without a DOI,
  a title the publisher marked ("RETRACTED: …") is flagged. A lookup that
  fails is reported, never taken for "not retracted". DOIs registered
  elsewhere (DataCite) have no record there and are not flagged.
- **The claim** is the citing sentence (`citing-sentences.ts`); each work
  it cites is checked by itself.
- **The evidence is gathered by the app, not the model**
  (`source-evidence.ts`): the work's Zotero item (same key or same title,
  nothing looser), its annotations, the passages of its text with most of
  the sentence's words (8,000 characters), and its abstract. So any model
  can do it, a small local one without tool calling included, and text in
  a source has no tools to misuse.
- **The answer is not taken on trust** (`citation-verdict.ts`). "The
  source says otherwise" and "the source credits another work" need a
  quote that is really in the evidence. "Nothing supports this" counts
  only when the source's text was read: an abstract leaves most of a paper
  out. Everything else is counted as unsettled, not raised.
- **Findings are comment threads** (ADR 0025) on the sentence, saying what
  they were checked against. A second finding on the same sentence is a
  reply; a sentence put right resolves the checker's own thread. A
  retraction is raised once per work, and not again once resolved.
- **Unchanged claims are not sent again.** Each settled claim is kept as a
  SHA-256 of its key, its sentence and the kind of evidence there was, in
  the reviewer's database, under the document's id. A new PDF in Zotero
  therefore has the claim checked again.
- **What is sent** (AGENTS.md §9): DOIs to Crossref; to the chat's
  provider, only for a document the author allowed it to read, each citing
  sentence with the evidence above. Never the whole document.

## Consequences

- With a cloud provider, passages of the author's own copy of a source
  leave the computer. The view says so beside the button; a local model
  keeps them here.
- Support elsewhere in a long paper can be missed, so "nothing I read"
  says what was read. Better passage finding (embeddings) can come later.
- "Cites a review where the primary source is meant" is caught when the
  source itself credits the claim to another work, not from the kind of
  publication.
- A deleted document's hashes stay in the reviewer's database: they hold
  no text.
