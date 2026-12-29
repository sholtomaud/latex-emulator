# 0073: Document classes as data, and Springer's llncs

Status: accepted (December 2026, part of #51 and #109).

## Context

The preview knew two classes, article and elsarticle, and asked which one it
had wherever they differ. #51 and #109 need Springer, IEEE, ACM, APS and
others, each checked against pdflatex. This is the first of them, `llncs`
(Lecture Notes in Computer Science), and what the rest will share.

## Decision

- **A class is data.** `classLayout()` (`src/latex/classes/layout.ts`)
  returns a `ClassLayout`: the page, how sections, captions and references are
  numbered and named, which headings run into the text, the theorems the class
  defines, and natbib's options. The renderer reads that. Only a title page is
  code, in `src/render/classes/<class>.ts`. What a class changes in the look
  is `src/styles/document/<class>.css`, under a class name on the document.
- **Text in the margins of pages** (running heads) is data too: `PageText`
  becomes CSS page-margin boxes (`src/render/page-text.ts`). The first page
  has only what is meant for it.
- **Theorems** (`src/latex/theorems.ts`): llncs's own, latex.ltx's
  `\newtheorem`, and amsthm's three styles, `\newtheorem*` and `proof`. A
  theorem the document doesn't define is a warning with a fix, because
  pdflatex stops there. Not done: `\newtheoremstyle`, `\swapnumbers`, and
  `\qedhere`.
- **Latin Modern Roman 9.** TeX sets 9pt text in its 9pt design, which is
  about 3% wider than the 10pt one made smaller, so lines broke elsewhere.
  Regular, italic and bold are shipped, with ties of their widths.
- **Bibliography.** `splncs04.bst` (LPPL), checked byte for byte against
  bibtex. Without natbib, the class turns three or more numbers in a row into
  a range, so the preview does.
- **Submitting.** An LNCS pack (ADR 0047) from Springer's template and
  guidelines. The page limit is each conference's, so the pack only says so.
- **Switching** (ADR 0048) is now one module for each class
  (`src/templates/formats/`): each reads its title page into the same `Front`
  and writes one back. Any class switches to any other, without a rule for
  each pair. Leaving llncs, the theorems the text uses are defined with
  amsthm; joining it, the ones the class has are not defined twice.

Two faults of the preview showed up on the way, and are fixed:

- table rules, frames and dot leaders are CSS backgrounds, which a print
  dialog leaves out unless "Background graphics" is ticked:
  `print-color-adjust: exact`;
- a heading at the top of a 10pt document's page was cut off by a fraction of
  a point in the PDF.

## Consequences

- `fixtures/llncs-basic` and `fixtures/amsthm-basic` hold the pages to 1pt
  vertically and 0.5pt horizontally, with pdflatex's line breaks. llncs is a
  two-sided class whose pages stretch to one height; the preview's don't, so
  the fixture says `\raggedbottom`.
- The fidelity tests now read baselines exactly. They used a letter's box,
  which the browser rounds to whole pixels.
- Not done: the `citeauthoryear`, `envcountreset`, `orivec` and `openbib`
  options.
