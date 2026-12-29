# 0075: Two columns

Status: accepted (December 2026, part of #109).

## Context

IEEE, the ACM's proceedings, Physical Review and ACL set their papers in two
columns. article's own `twocolumn` option has the same parts with none of
their looks, so it comes first.

## Decision

- **The columns are CSS columns** on `.latex-document`. The browser's print
  engine fills them one after the other, page by page, as TeX does. The page
  geometry has a `columnSep` when the text is in two columns, whichever class
  asks for them; `\linewidth` and `\columnwidth` follow it.
- **On screen, a row of columns is a page tall** and the next page's row comes
  below it, with `column-wrap: wrap` and `column-height` (Chromium 145 and
  later). The preview then reads in the order of the PDF, not down one very
  long column and up again. A browser without them shows a single column of
  the right width, so its lines still break where the PDF's do. The rows
  under a title are a full page tall, so on screen the first page's columns
  are longer than in the PDF.
- **`\maketitle`, `figure*` and `table*` span the columns.** The starred
  floats stay where they are written, like the others (ADR 0012): the columns
  above them are balanced. pdflatex moves them to the top of a page.
- **Every column starts with a baseline `\topskip` down**, after a title, a
  wide float or a break too. The printed page is 3pt taller than TeX's, so
  that a column's last line has its line box and both hold the same number of
  lines. The page number stays where it was.
- The abstract is a section, `\newpage` ends the column and `\clearpage` the
  page, as article.cls has it.

One difference in every article was found and fixed: the date under the
authors was 2pt too high in 10pt and 12pt documents, where TeX falls back to
`\lineskip`.

## Consequences

- `fixtures/twocolumn-basic` holds both columns of a page to pdflatex, and
  `page-breaks.spec.ts` checks that two pages take 200 lines, and no more.
- The columns end where they end, as with `\raggedbottom`; pdflatex stretches
  the space in them so that they end together (`\flushbottom`).
- Footnotes are still at the end of the document (ADR 0003).
- Not done: `\twocolumn` and `\onecolumn` in the text, the multicol package,
  `\setlength{\columnsep}`, and a report in two columns, whose contents and
  chapter titles span the page.
