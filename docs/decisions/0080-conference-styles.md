# 0080: ACL, and conferences whose format is a style file

Status: accepted (December 2026, part of #51 and #109).

## Context

The ACL's conferences (ACL, EMNLP, NAACL, EACL, AACL) review papers through
ACL Rolling Review and set them with `acl.sty`, a style file for article. It
isn't in TeX Live, so there is no pdflatex reference to hold the preview to,
and it isn't ours to ship (ADR 0048). Papers with such a style looked like
article until now. ACL publishes the measures of its page.

## Decision

- **`\usepackage{acl}` sets the page as a class does.** It is recorded with
  the document class, and gives a layout of its own (ADR 0073): A4, two
  columns, Times, and ACL's sizes, all from its formatting page.
- **What ACL doesn't publish is a choice of ours,** and the style sheet says
  so where it happens: the leading of the title, and the space around it and
  around headings.
- **It is called an estimate.** The report and the note on switching tell the
  author to check the PDF that `acl.sty` makes, and to submit that one.
- **`review` prints no names,** as the style does, and a paper without it
  isn't anonymous.
- **The references are shown in plainnat's style,** with a message that names
  `acl_natbib.bst`, which the app doesn't have.
- `\And` and `\AND` separate authors, in every conference's style.

## Consequences

- There is no fidelity fixture for it. Unit tests hold the page to ACL's
  numbers.
- The ruler of line numbers beside a review copy isn't drawn, and
  `\citeposs` isn't known.
- There is a template, a submission pack for ACL Rolling Review, and a
  document can be switched to ACL and back. The pack measures pages in the
  venue's own type when the document loads its style.
- Springer's `sn-jnl` and `svjour3` classes aren't in TeX Live either, and
  Springer publishes no such measures. Its journals are left out.
