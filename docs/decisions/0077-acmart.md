# 0077: acmart

Status: accepted (December 2026, part of #51 and #109).

## Context

ACM's journals and conferences use acmart.cls. One class has a dozen formats,
fonts of its own, and a title page written as data: authors, affiliations,
concepts and copyright come before `\maketitle`, in any order.

## Decision

- **Three formats are laid out:** `manuscript`, which is what most ACM venues
  review, `acmsmall` for journals and `sigconf` for proceedings, from
  acmart.cls 2.03, as class data and a style sheet (ADR 0073) on one or two
  columns (ADR 0075). The others are shown as the nearest of these, and an
  info message says so.
- **The title page is read into data, then set.** `acmFront` collects what the
  document says; `src/render/classes/acmart.ts` prints it as each format does,
  with the concepts, the keywords, the reference format, and the names left
  out under `anonymous`. ACM's 73 journals and their ISSNs come from the class.
- **The text is Linux Libertine**, headings Biolinum, code Inconsolata, and
  maths Libertinus Math in place of newtxmath, whose letters are Libertine's
  too. They are subsets, renamed as the OFL asks, 550 KB in all, and only a
  document in acmart loads them.
- **Lines are filled from a space of .19em.** Libertine's is .25em. TeX may
  shrink it to .167em, and the class loads microtype, which also narrows the
  letters by up to 2%.
- **Copyright, permission and addresses go with the footnotes** at the end
  (ADR 0003). A government's copyright line has no permission text.
- **The page count in the reference format is `??`**, as `\pageref` is: only
  the printed PDF knows it.
- `\setcitestyle` works in every class with natbib, and `\citestyle` in
  acmart.
- **Reference files now hold baselines.** Libertine's font descriptors make
  the boxes poppler reports useless, so `make-reference.sh` also reads where
  `pdftocairo` draws each line.

In every class, a paragraph that starts right after a float written between
paragraphs is now indented, as in TeX.

## Consequences

- `fixtures/acm-journal`, `acm-conference` and `acm-manuscript` hold the three
  title pages, headings, lists, a theorem, a table and a bibliography to
  pdflatex: every line breaks where it does, within 1pt.
- `ACM-Reference-Format.bst` ships (public domain), byte for byte with bibtex
  in the unit tests. It showed that `add.period$` gives a text of nothing but
  braces its full stop, which the emulator didn't.
- There are templates for a journal and a conference paper and a submission
  pack, and a document can be switched to acmart and back. Its affiliations
  are told apart by their commas, so the author is asked to check them.
