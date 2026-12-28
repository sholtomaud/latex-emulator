# Submission, templates and importing

Open work on submission packages, templates, the workbench layout, project import. How these files work: [backlog.md](../backlog.md).

## In progress

- **Submission packages** (#51). Done: the arXiv package with its `.bbl`,
  and the pre-flight report (ADR 0037); submission packs for Elsevier,
  ICML, ICLR, NeurIPS and TMLR, pages measured on the real layout, and a
  cover letter (ADR 0047). Next: a journal class at a time, each with
  fixtures and its pack (IEEE, ACM, Springer). Follow-ups: compare the page
  estimate with a PDF made by a venue's own style; read each pack's rules
  again when its next year is announced; leave comments out of the packed
  source; and upload a package to arXiv once to confirm it is accepted.
- **Templates and switching format** (#109, ADR 0048). Done: the gallery,
  switching between article, elsarticle and three venues' style files, and
  an anonymous copy. Next: a template and a switch for each class as it
  arrives (#51). Follow-ups: ICML's title page; splitting several names in
  one `\author`; the preview's pages for `highlights` and
  `graphicalabstract`.
- **Grant proposals** (#73, ADR 0049). Done: templates and packs for NIH
  (R01, R21/R03 and the biosketch text), NSF, ERC 2027 (Starting and
  Consolidator), UKRI and ARC DP27; the `geometry` package;
  `\pagestyle{empty}`; limits written as comments; the budget check.
  Follow-ups: ERC Advanced and Synergy; NIH career and fellowship awards;
  the ERC's page header (`fancyhdr`); a download per part; read the rules
  again when each funder's next guide comes out.
- **Tenders** (#78, ADR 0072). Done: the compliance matrix from a tender's
  `.docx` or text, a response or a quotation from a template, and the report
  of what is unanswered. Follow-ups: read PDFs; Word's automatic clause
  numbers; the matrix as a spreadsheet for portals that ask for one.
- **The on-ramp** (roadmap #74, step 2, agreed December 2026), in four
  PRs: ~~import Overleaf and Prism zips~~ (#53, ADR 0028; first because
  Prism deletes its data on shutdown), ~~plain-English errors with
  one-click fixes~~ (#89, ADR 0029; the pdflatex log reader waits for the
  pre-flight, #51), ~~paste from Word, Google Docs and Markdown~~ (#88,
  ADR 0030; still to do: images in rich text, footnotes, Word equations,
  super- and subscripts, and `.docx`/`.md` file import), and ~~a
  read-only share link that takes comments~~ (#90, ADR 0031; still to do:
  figures in the link, and a way to share long documents). Import follow-ups:
  keep the files of a multi-file project once `\input` is supported
  (Tier 3), and import `.docx`/`.md` through #88's converter.

## Next

- ~~**Activity bar and side bars** (ADR 0022)~~ (done, three PRs): the
  activity bar and primary side bar; the Explorer tree; the secondary
  side bar on the right with the Assistant shell. Later: a draggable
  width for the left side bar (the Assistant's is done), an Outline and
  a Problems view.

## Deferred follow-ups

- Explorer (ADR 0022): folder rows for images in subfolders; a real ARIA
  tree with a context menu for row actions; opening a `.bib` row to show
  its cited entries; make the `BaseComponent` render-once fix upstream in
  `sholtomaud/boba`.

## For AGENTS.md

- §5, `submission/`: also submission packs, one venue's rules as data in
  `packs/`, checked by `check-pack.ts`, with pages measured by `measure.ts`
  (ADR 0047). `arxiv-dialog/` is the report for every venue.
- §11: the Download menu's arXiv report also checks a document against
  Elsevier's and four machine learning venues' rules, and drafts a cover
  letter (ADR 0047).
- §5, add `templates/`: what a document can start from, and switching an
  open one's format (ADR 0048); and `components/template-dialog/`.
- §6, elsarticle: `highlights` and `graphicalabstract` are recognised and
  left out of the preview.
- §10, **LaTeX projects**: also compiles the cover letter, every template,
  and every fixture switched to the other class.
- §5, `latex/classes/`: also `geometry-package.ts`, the page the `geometry`
  package's options and `\pagestyle` give (ADR 0049).
- §6: `geometry` (as package options or `\geometry{…}`) moves from Tier 2 to
  Tier 1, except `twoside`, `twocolumn` and `includemp`; and `\pagestyle`
  with `plain` and `empty`.
- §11: the report also covers grant proposals, with a limit for each part, and
  reads limits from comments such as `% limit: 750 words` (ADR 0049).
- §5, add `tender/`: a tender's requirements, the compliance matrix and its
  check (ADR 0072); and `components/tender-dialog/`.
- §11: Templates and formats also answers a tender: its requirements become a
  compliance matrix whose `\ref`s name the answers (ADR 0072).
