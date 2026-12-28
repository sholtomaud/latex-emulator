# 0074: The report class, for theses

Status: accepted (December 2026, part of #109).

## Context

#109 lists a thesis among its templates. A thesis has chapters, a title page,
an abstract on a page of its own, lists of figures and tables, and lettered
appendices. That is LaTeX's `report`.

## Decision

- **`report` is a class like the others** (ADR 0073), with article's page and
  sizes, which it shares through `size1x.clo`. `chapters` in its layout makes
  `\chapter` the first level: sections, equations, floats, listings and
  footnotes count within it.
- **Headings keep their order in HTML.** A chapter is the `h2`, and its
  sections `h3`, so screen readers, Word and the submission checks see the
  same tree as in an article.
- **`titlepage`** is a page the height of the text block. `\maketitle` and
  the abstract share out the space as TeX's three `\vfil`s do. The pages have
  no number and don't count, through a named `@page`.
- **For every class:** `\appendix`, `\listoffigures`, `\listoftables`,
  amsmath's `\numberwithin`, the `titlepage` environment, and article's
  `titlepage` option. `\chapter` in a class without it is an error, as in
  pdflatex.
- **The Thesis template** uses `report` and geometry.

Two differences from pdflatex in every class were found and fixed: the
contents' dot leaders were three times too dense, and a heading after a table
or figure had about 11pt too little space above it.

## Consequences

- `fixtures/report-chapter` holds a chapter's first page to pdflatex, and
  `fixtures/report-basic` the title page. The other pages of `report-basic`
  were compared by hand, in the printed PDFs: within 1.5pt.
- Page numbers in the contents are still `??`, which matters more in a thesis
  than in a paper. Browsers don't tell a page where it is printed.
- Not done: `\part`, the `book` class, two-sided theses, and a preview of a
  university's own class.
