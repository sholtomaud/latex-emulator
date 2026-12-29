# 0064: The originality check

Status: accepted (December 2026, #111).

## Context

Journals run each submission through a similarity service before a person
reads it. Authors want to know first: words taken from a source and not
quoted, or quoted and not cited. The services (Crossref Similarity Check,
Turnitin) work under an institution's contract, compare with texts we can't
reach, and need the manuscript uploaded.

## Decision

- **The comparison runs on this device** (`src/quality/originality/`), with
  what the author already has: the index of their papers (ADR 0057), with
  full text where Zotero has it; abstracts in their library; and the papers
  the related-work radar found (ADR 0058).
- **OpenAlex gets DOIs only**, of cited works we have no text or abstract
  for. The manuscript is never sent, and neither is a sentence of it.
- **A finding is at least ten words** in the same order, four of them
  carrying meaning. Up to two words may be changed, added or missing
  between stretches of five. Shorter runs are how people write.
- **What matters is how it is used.** Quoted and cited: no finding. Quoted
  only: cite it. Cited only: add quotation marks or reword. Neither: both.
- **Findings are comments** that start with "Originality". They go when the
  passage is put right. One the author resolved isn't raised again.
- **No percentage.** A similarity score says nothing about whether a shared
  passage is a problem, and ours would be mistaken for the journal's.

## Consequences

- It finds only what is shared with texts the app has. The status line says
  how many there were, and how many with their full text. A clean result
  doesn't mean that a journal's service will find nothing.
- A paraphrase that keeps the ideas and changes the words isn't found.
- An institution's similarity service can be connected later, one vendor at
  a time, with its agreement and a click by the author for each upload.
