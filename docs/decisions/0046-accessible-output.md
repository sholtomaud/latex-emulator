# 0046: Accessible output: a tagged PDF, a web page, and checks

Status: accepted (December 2026). Issue #72.

## Context

Issue #72: publishers, universities and public bodies increasingly ask for
accessible papers. The issue asks for a tagged PDF, an accessible HTML
version, and checks for missing alt text, poor contrast and table headers.

Our PDF comes from the browser's print engine (AGENTS.md §1), so its tags are
whatever Chromium derives from the page. We measured that with
`pdfinfo -struct-text` on tagged output from Chromium's `page.pdf()`:

- Already tagged: section headings, paragraphs, lists, language, reading order.
- Not tagged, or wrongly: the title, the abstract's heading, the contents
  list, header cells (LaTeX has none), the table lines (empty cells), and
  formulas, which were loose letters.
- Chromium never writes a `Formula` tag or embeds MathML, and ignores
  `alttext` and `aria-label` on a bare `<math>`. With `role="img"` and an
  `aria-label` a formula becomes a `Figure` with alternative text.

## Decision

**Say what things are, once.** `src/accessible/semantics.ts` adds roles and
labels to the renderer's tree before it becomes DOM. It adds attributes only,
so nothing moves on the page. The rows above a table's first inner rule
(`\midrule`, `\hline`) are its header, as LaTeX has no other sign.

**Formulas and code are described only while printing.** On screen, MathML is
better than any description: a screen reader can explore it. Between
`beforeprint` and `afterprint` each formula and listing is an image labelled
with its text (`E = m c^2`), because that is the most a Chromium PDF can hold.

**Alt text is graphicx's own `alt` key**: `\includegraphics[alt={…}]{…}`.
pdflatex accepts it, so the document stays standard LaTeX. `alt={}` marks
decoration.

**The web page is the version to rely on.** Download → Accessible web page
writes one HTML file (`src/accessible/html.ts`): real headings, `<th scope>`,
`<figure>`, `<dl>`, native MathML with `alttext`, footnotes and contents as
links, pictures inside the file. It has no scripts, makes no requests, says so
in its own CSP, and reflows down to a phone. It doesn't imitate the printed
page; that is the PDF's job.

**Checks open first** (`checks.ts`, `contrast.ts`): no alt text, alt text that
is a file name, a table without a header row, a skipped heading level, no
title, and colours in a PNG or JPEG under WCAG's 3:1 for graphics. They are a
report, not lint markers, so nobody is nagged while drafting.

## Consequences

- We don't claim PDF/UA or WCAG conformance, and the dialog says so.
  Chromium writes no PDF/UA identifier and tags formulas as figures.
- The tags were checked in Chromium's `page.pdf()`. The app prints through the
  browser's dialog, whose tagging is the browser's choice. Firefox and Safari
  weren't checked.
- The contrast check leaves out greys (grid lines are meant to be faint),
  photographs, and PDF figures, whose pixels we can't read.
- A table without an inner rule has no header cells, and row headers can't be
  told apart at all.
- PDF figures appear in the web page as a box with their description, since
  browsers can't draw them as images.
- The language is always English, as in the rest of the emulator.
