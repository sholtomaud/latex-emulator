# 0078: REVTeX (revtex4-2)

Status: accepted (December 2026, part of #51 and #109).

## Context

The American Physical Society's journals use revtex4-2.cls. It has no
`\and`: each `\author` is followed by that author's e-mail and affiliations,
and the class works out who shares which. It also changes what BibTeX reads,
and by default sets footnotes in the list of references.

## Decision

- **Physical Review's layout, from REVTeX 4.2f,** as class data and a style
  sheet (ADR 0073): the journal's page in 10pt, in one column or two
  (`reprint`, `twocolumn`), and the manuscript in 11pt or 12pt at one and a
  half spacing (`preprint`, `tightenlines`). `prl` has no section numbers and
  no heading over the acknowledgments. Options for other societies (`aip`,
  `osa`) and `rmp` are shown as a Physical Review paper, and an info message
  says so.
- **The title page is read into groups of authors,** then set with the
  affiliations under each group, or with `superscriptaddress` each affiliation
  once, with its number. An author's `\email`, `\homepage`, `\thanks` and
  `\altaffiliation` are one note, which goes with the footnotes at the end
  (ADR 0003).
- **BibTeX is given what the class gives it:** the `@CONTROL` entries that
  tell `apsrev4-2.bst` how to print pages, titles and years, and each
  `\footnote` as an entry of its own, so that footnotes are numbered among the
  references. The arXiv package's `.bbl` gets the same, and it is bibtex's
  byte for byte. A class can now name the bibliography style that is used
  when the document doesn't.
- **An appendix's equations have its letter,** (A1), and `\appendix*` is a
  single appendix without one.
- `\onlinecite` and `\textcite` are natbib's `\citealp` and `\citet`.

## Consequences

- `fixtures/revtex-article`, `revtex-letter` and `revtex-preprint` hold the
  three layouts to pdflatex: every line breaks where it does, within 1pt.
- The references start under both columns, as REVTeX's do, but fill the first
  column before the second. REVTeX makes the two the same length.
- `widetext` stays in its column.
- Centred lines of authors have spaces a little wider than TeX would give
  short ones and narrower than long ones: it stretches them by the line's
  length.
- The space under the abstract assumes that its last line has a letter that
  goes below the line.
- There are templates for an article and a Letter and a submission pack, and
  a document can be switched to revtex4-2 and back.
