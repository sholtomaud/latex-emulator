# Journal classes

Open work on elsarticle and the classes after it. How these files work: [backlog.md](../backlog.md).

## In progress

Nothing. The classes #51 and #109 needed are done, one pull request each:

- **llncs**, done (ADR 0073).
- **report**, for theses, done (ADR 0074).
- **article in two columns**, done (ADR 0075).
- **IEEEtran**, done (ADR 0076).
- **acmart**, done (ADR 0077).
- **revtex4-2**, done (ADR 0078).
- **apa7**, done (ADR 0079).
- **ACL**, done (ADR 0080).
- **ICML**, done (ADR 0081).

## Next

- **elsarticle phase B (ADR 0018):** `review` (1.5 line spacing); `1p` and
  `3p` (elsarticle.cls's geometry values, two-sided); the class's list
  spacing; `\newproof`/`\newdefinition` (as `\newtheorem`, ADR 0073);
  `\footnotesize` captions; `highlights` and `graphicalabstract`. Then `5p` (two columns). Each measured with a
  fixture.
- **llncs (ADR 0073):** the `citeauthoryear` and `envcountreset` options.
- **Theses (ADR 0074):** page numbers in the contents, `\part`, the `book`
  class and two-sided pages. Word (`src/docx/`) has no style for the fifth
  heading, a report's `\subsubsection`.
- **Two columns (ADR 0075):** `\twocolumn` and `\onecolumn` in the text,
  multicol, `\setlength{\columnsep}`, a report in two columns, and columns
  that end together (`\flushbottom`).
- **IEEEtran (ADR 0076):** the one-column drafts (`draftcls`, `peerreview`),
  `compsoc`, `transmag` and `technote`; biographies with their photograph;
  `\IEEEeqnarray` and the `IEEEtran` list options; `\thanks` at the foot of
  the first column.
- **acmart (ADR 0077):** `acmlarge`, `acmtog` and `sigplan`; the line
  numbers of `review`, the colours of `screen`, and `authordraft`; ORCID
  links; the permission block at the foot of the first column.
- **revtex4-2 (ADR 0078):** `widetext` across the page; the references
  across the page, in columns that end together; `rmp` and its
  `apsrmp4-2.bst`; the AIP's journals (`aip4-2.rtx`).
- **apa7 (ADR 0079):** the `jou` and `doc` modes; citations with biblatex
  and biber, or with apacite's own commands (`\citeA`); Times and the other
  fonts; author notes' ORCID icon; `\maskcite`.
- **ACL (ADR 0080):** the ruler of a review copy; `\citeposs`; compare the
  page with one that `acl.sty` makes, when someone has it at hand.
- **ICML (ADR 0081):** compare the page with one that its style makes, when
  someone has it at hand; its `algorithmic`.
- **ICLR, NeurIPS and TMLR:** one column, from the measures each publishes, as
  ADR 0080 does for ACL.
- **Springer's journals:** `sn-jnl` and `svjour3` aren't in TeX Live, so
  there is no reference to measure against.
- **Displays after a short line:** TeX puts less space round them
  (`\abovedisplayshortskip`), in every class.
- **amsthm:** `\newtheoremstyle`, `\swapnumbers`, `\qedhere`.

## For AGENTS.md

- §5: `src/latex/classes/layout.ts` says what each document class decides,
  as data (ADR 0073); `src/render/classes/` has the title pages,
  `src/styles/document/<class>.css` the look, and `src/render/page-text.ts`
  the running heads. `src/latex/theorems.ts` reads `\newtheorem` and amsthm.
  `src/templates/formats/` has one module for each class a document can be
  switched to.
- §6, Preamble: `llncs` too (ADR 0073: its title page, running heads,
  theorems, `credits`, captions and `splncs04.bst`). Theorems: `\newtheorem`,
  amsthm's `\theoremstyle`, `\newtheorem*` and `proof`; take "theorem-style
  environments" out of Tier 3.
- §6: `report` (ADR 0074: chapters, the title and abstract pages,
  `\appendix`, `\listoffigures`, `\listoftables`, `\numberwithin`). Take
  `report` out of Tier 3.
- §7, Fonts: LM Roman 9 sets 9pt text.
- §6: article's `twocolumn` option, with `figure*` and `table*` across the
  columns (ADR 0075). Take `twocolumn` out of Tier 2, and its "later" out of
  Tier 1.
- §6: `IEEEtran`, `journal` and `conference` (ADR 0076: its title pages,
  running heads, abstract and index terms, `\IEEEPARstart`, headings,
  appendices, captions, theorems and `IEEEtran.bst`); `cite` sorts and joins
  numbers in every class.
- §7, Fonts: TeX Gyre Termes sets Times (Termes Caps its small capitals,
  made as ptmrc7t makes them), with `text-rendering: geometricPrecision`.
- §7, Pagination: two-column text is shown page by page on screen, where the
  browser has `column-wrap`.
- §6: `acmart`, in `manuscript`, `acmsmall` and `sigconf` (ADR 0077: its
  title pages, CCS concepts, reference format, running heads, `acks`,
  theorems and `ACM-Reference-Format.bst`); natbib's `\setcitestyle`.
- §7, Fonts: Linux Libertine, Biolinum, Inconsolata and Libertinus Math for
  acmart, under the OFL (`src/assets/fonts/OFL-LIBERTINE.TXT`).
- §6: `revtex4-2` for Physical Review (ADR 0078: affiliations by group or by
  number, `ruledtabular`, `acknowledgments`, appendices, footnotes among the
  references, and `apsrev4-2.bst`).
- §6: `apa7`, the manuscript and the student paper (ADR 0079: title page,
  author note, abstract, masked copies, APA's headings and captions, floats at
  the end, appendices, and `apacite.bst` with the `natbib` option).
- §6: conferences whose format is a style file for article: `acl` (ADR 0080),
  from the measures ACL publishes, with no pdflatex reference.
- §6: `icml20XX` (ADR 0081: its title commands, `\twocolumn[…]` around them,
  affiliations and notice, running head); `\vskip` in every class.
- §7, Paged media: double-spaced pages start higher and end lower, as
  two-column ones end lower, so that each has as many lines as TeX's
  (`printedPage`).
- §10: a fidelity fixture can name the `page` it compares.
- §10: `reference-lines.json` has each line's `baseline`, from
  `pdftocairo -svg`; the fidelity spec uses it where there is one.
