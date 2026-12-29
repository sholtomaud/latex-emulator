# 0076: IEEEtran

Status: accepted (December 2026, part of #51 and #109).

## Context

IEEE's journals and conferences use IEEEtran.cls. It is two dense columns of
Times, with rules of its own for nearly everything article.cls decides.

## Decision

- **`journal` and `conference` are laid out** in 10, 11 and 12pt, from
  IEEEtran.cls 1.8b, as class data and a style sheet (ADR 0073) on two
  columns (ADR 0075). The other layouts (`compsoc`, `transmag`, `technote`,
  the one-column drafts) are shown as the nearest of the two, and an info
  message says so.
- **Times is TeX Gyre Termes**, which has the metrics of the URW Times
  pdflatex uses. Its small capitals are a font we make: psnfss's are capitals
  at 80%, and every glyph .05em wider, not the face's own (scaled with fontTools).
- **Glyphs keep their own widths** in this class (`geometricPrecision`).
  Chromium otherwise rounds each to a pixel on screen, and Times's then add
  up to a word too many in every other line, while the printed line is right.
- **Justified lines start from Times's own .25em space.** IEEEtran's is .35em
  and can shrink to .23em; TeX uses nearly all of that in columns this narrow.
- **The space under the title is measured.** `\IEEEquantizevspace` picks the
  space that makes the title a whole number of lines tall, so the preview
  measures the title it has laid out and sets `--title-gap`
  (`src/render/title-gap.ts`), before printing too.
- **The page starts up to a pixel lower than TeX's**, by as much as the
  browser's rounding lifts each baseline, so the lines land where TeX's do.
- **What `\thanks` says goes with the footnotes** at the end (ADR 0003),
  without a mark, as the class has it.
- `cite.sty` sorts numbers and joins runs, in every class. IEEEtran sets
  them as [1], [2] and [4]–[6].

A heading right after another has no space above it, in every class:
`\@startsection` skips it. The emulator added it, 4pt in article.

## Consequences

- `fixtures/ieee-journal` and `fixtures/ieee-conference` hold both title
  pages, both columns, a table, a theorem, an appendix and the references to
  pdflatex: every line breaks where it does, within 1pt.
- `IEEEtran.bst` ships (LPPL), byte for byte with bibtex in the unit tests.
- There are templates for a journal and a conference paper, a submission pack
  with IEEE's rules, and a document can be switched to IEEEtran and back.
  `\thanks{A is with X (e-mail: y).}` is read as A's address and e-mail.
- Maths is still Latin Modern's; pdflatex sets it in Computer Modern too,
  unless the author loads a Times maths package.
