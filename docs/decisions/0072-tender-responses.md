# 0072: Tender responses and the compliance matrix

Status: accepted (December 2026, #78).

## Context

A bid is thrown out when it misses one mandatory requirement among dozens
spread over the buyer's documents. #78 asks for templates, the buyer's
limits, a compliance matrix built from the tender's documents, and exports
for the portals. The packs, per-section limits and Word download exist
already (ADRs 0047, 0049, 0038).

## Decision

- **"Answer a tender"**, in the Templates and formats dialog, takes the
  buyer's `.docx` or text files, or pasted text. Everything stays in the
  browser.
- **Requirements** (`src/tender/requirements.ts`) are the clauses that say
  must, shall or should, or tell the bidder to do something. What the buyer
  promises to do is left out. The rules are plain patterns, not a model, so
  they miss some and catch others wrongly: the person unticks what isn't one,
  and is told to look for the rest.
- **The matrix is a table in the document.** Each row's `\ref` names the
  section that answers it, and the answer carries the `\label`. The numbers
  are then always right, and the PDF and Word file have the matrix too. A
  `tabular` can't break over pages, so a long matrix is several.
- **"Start a response"** writes a document with a place for each answer, the
  requirement in a comment beside it, and any limit the clause set as a
  `% limit:` comment (ADR 0049). **"Add the matrix"** puts it in the open
  document, or replaces the one there after an addendum.
- **The report** says which requirements have no answer (an error for must, a
  warning for should) and which answers are still in brackets. The pack asks
  for the parts most buyers want, as things to check, since the buyer's own
  documents decide.
- **A limit under `\begin{document}`** is the whole document's.

## Consequences

- PDFs can't be read without a new dependency, so the dialog asks for their
  text to be pasted. Many tenders are PDFs; reading them is a follow-up.
- Numbers that Word makes itself aren't in a `.docx` file's text. Those
  requirements are called R1, R2 and so on.
- The matrix is English only, like the patterns.
