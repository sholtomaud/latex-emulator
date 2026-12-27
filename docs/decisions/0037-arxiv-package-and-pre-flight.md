# 0037: The arXiv package and its pre-flight report

Status: accepted (December 2026, the first part of #51).

## Context

The project zip (ADR 0015) is what pdflatex needs on the author's own
machine. A submission needs something slightly different, and authors find
out what at the portal, when it refuses the upload. #51 asks for packages
per venue with a report of what would be refused, arXiv first.

arXiv's rules, from its help pages as read in December 2026
([TeX submissions](https://info.arxiv.org/help/submit_tex.html),
[submission overview](https://info.arxiv.org/help/submit/index.html),
[common mistakes](https://info.arxiv.org/help/faq/mistakes.html),
[sizes](https://info.arxiv.org/help/sizes.html),
[metadata](https://info.arxiv.org/help/prep.html),
[00README](https://info.arxiv.org/help/00README.html)):

- It compiles from the package's root, with TeX Live 2025 by default.
- A `.bbl` named after the main `.tex` is used as it is. Since November
  2025 it also runs BibTeX when there is only a `.bib`.
- File names may use only `a-z A-Z 0-9 _ + - . , =`. Hidden and unused
  files are unwelcome.

## Decision

- **One menu item**, "arXiv package (.zip)", after "Project (.zip)". It
  opens the report first; the zip is saved from there. The button says
  "Download anyway" when something must be fixed: the author may mean to
  add a file by hand.
- **The package** (`src/submission/arxiv-package.ts`, pure, on top of
  `buildProject()`):
  - the `.tex`, unchanged, at the root;
  - the `.bbl` our BibTeX emulator writes (ADR 0007), without the `.bib`.
    arXiv publishes the source, and `.bib` entries can hold private notes;
  - the cited `.bib` entries instead, when the document uses a style the
    app doesn't ship, so that arXiv runs BibTeX itself;
  - only the images the document includes;
  - a `00README.json` naming the main file and `pdflatex`, so nothing is
    left to detection.
- **The report** (`preflight.ts`, pure) has three levels:
  - Fix: arXiv would refuse it, or pdflatex would stop. For example a
    syntax error, a missing figure, a file name, `\input`, biblatex, or an
    abstract over 1,920 characters.
  - Check: accepted, but probably not wanted. For example an undefined
    citation, `\today`, double spacing, or an image over 34 megapixels.
  - Note: comments anyone will be able to read, and classes and packages
    that may not be in TeX Live.
- **It reuses what the app already finds.** The renderer's reference,
  citation and image diagnostics are included. The ones about the
  emulator's own limits (`\pageref`, unsupported commands) are not: arXiv
  has a real pdflatex.
- **The source is never rewritten.** A bad file name is reported, not
  renamed.

## How it is checked

`npm run check:projects` also writes the arXiv package of the starter
document and every fixture. Each must compile with pdflatex and no
bibtex, its `.bbl` must equal real bibtex's byte for byte, and the
pre-flight must find nothing to fix in it.

Writing those tests showed the parser calling `_` an error in
`\includegraphics{my_plot.png}` and in class and package names. pdflatex
accepts it there, so now the parser does too.

## Consequences

- No package has been uploaded to arXiv itself. The rules come from its
  help pages and can change; each check names its page.
- The report can't say whether a package is in TeX Live. It lists the ones
  it doesn't know.
- The compile check runs with the TeX Live of CI's Ubuntu, not arXiv's 2025.
- Journal classes, submission packs, OpenReview and a cover letter stay in
  #51. A pack can reuse `Finding` and the dialog.
- Not done: removing comments from the packed source.
