# 0047: Submission packs

Status: accepted (December 2026, part of #51).

## Context

ADR 0037 built the arXiv package and its report. #51 asks for the same for
journals and conferences: their word and page limits, the sections they
require, figure resolution, and anonymity where reviewers must not see the
authors. It also asks for a cover letter drafted from the abstract.

The rules differ by venue and change every year, and most venues supply a
class or style file that this app doesn't lay out.

## Decision

- **A pack is data** (`src/submission/pack.ts`): one venue's limits,
  sections and way of submitting, with the page they were read on and when.
  `check-pack.ts` is the one checker. It reuses the arXiv report's findings
  that hold for any pdflatex submission. A new venue is a new object in
  `src/submission/packs/`, with no new code.
- **The arXiv dialog offers them** under "Submit to", and remembers the
  choice for each document. The report links to the venue's page and says
  when it was read, because the rules will change.
- **The first packs:** Elsevier (what its guides for authors share),
  ICML 2027, ICLR 2027, NeurIPS 2026 and TMLR.
- **Where journals of one publisher differ, the report says "Check", not
  "Fix".** Elsevier's abstract limit is 100 words in one guide and absent
  in another, so 250 is only the point where the report says to look.
- **Pages are measured, not guessed from words** (`measure.ts`). The
  document is laid out in a hidden preview whose text runs through columns
  the size of the page's text block. Chromium breaks columns by the rules it
  breaks printed pages with, so the count is the PDF's.
- **For a venue with its own style, the count is an estimate**, and says so.
  It uses the venue's text block, type size and leading, widened for Times,
  which runs narrower than Computer Modern. Within 5% of the limit it is a
  "Check".
- **The source is never rewritten without a click.** A missing section has
  an "Add it" button that puts a starting text before the references, as one
  undo step. Anything the author must write or confirm is in [brackets].
- **Anonymity** looks only at what reaches the PDF: names on the title page
  (unless the venue's style hides them), acknowledgements, grant numbers,
  first-person mentions of earlier work, links to personal pages, and the
  authors' names in the text.
- **The cover letter is a new document**, made from the paper's title,
  journal, authors and abstract. No model writes it, and nothing is made up.

## How it is checked

- Unit tests for each check, and for a paper that passes each pack.
- `e2e/specs/submission-packs.spec.ts` compares the pages measured with the
  pages of a PDF printed by Chromium, at three type sizes.
- `npm run check:projects` compiles the cover letter with pdflatex. That
  found a `[` after `\\`, which LaTeX reads as a length.

## Consequences

- The app's own PDF is not what a conference wants. Its pack says to compile
  the package with the venue's style file instead.
- The estimate has not been compared with a PDF made by a venue's own style
  file. ICLR's text block is taken to be NeurIPS's, and ICML's is from its
  2025 template; neither 2027 file was opened.
- Footnotes count at the length they have at the end of the document
  (ADR 0003).
- Packs go out of date. Each needs reading again when its venue announces a
  new year.
- IEEE, ACM and Springer packs wait for their classes, which stay in #51.
