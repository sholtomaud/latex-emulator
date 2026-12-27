# 0038: The document as a Word file

Status: accepted (December 2026, #52, the export half).

## Context

Most papers have a co-author or supervisor who works in Word. #52 asks for a
`.docx` they can edit, and later for their edits back. The maintainer's review
(18 December) chose TypeScript writing OOXML from the render tree over
Pyodide with python-docx, with the equations as OMML so they stay editable.

## Decision

- **Download → Word (.docx)** writes what the preview shows, from the
  renderer's tree (`src/render/`). Numbers, citations and references are
  therefore the preview's own, and `src/docx/` never parses LaTeX. It is
  pure apart from `docx-service.ts`, uses our zip writer, adds no
  dependency, and loads when first asked for.
- **Word's own features where it has them**: heading, caption and other
  styles, lists, footnotes, tables, a contents field, equations. Sizes, page
  and margins come from the class geometry.
- **Typed text for numbers LaTeX owns**: headings, captions, equations,
  citations and `\ref`. The `.tex` stays the source of truth, so a number
  Word recomputed could only disagree with it.
- **Changes are tracked from the start** (`w:trackRevisions`), so the author
  sees each edit, and the import can use them. The co-author can switch it
  off in Word.
- **Fonts**: Cambria, with Cambria Math for equations, Courier New for code.
  Co-authors don't have Latin Modern, and Word would replace it with
  whatever it likes.
- **Equations** are converted from our MathML (`omml.ts`). Numbered ones, and
  `align`, are a table without borders: the number in the last column, each
  aligned part in its own. Word's other way (`#(1)` in an equation array)
  shows its `#` in LibreOffice. `aligned` and `split` are equation arrays.
- **Images**: PNG and JPEG go in as they are. Word can't show a PDF, so a PDF
  figure (or a missing one) leaves its name in brackets, and a notice says
  which.

## Consequences

- It is a document to edit, not a copy of the page: Word breaks lines and
  pages its own way. The PDF remains the faithful one.
- The contents have no page numbers until the field is updated in Word
  (right-click, Update Field).
- Not carried over: `\big` sizes (plain brackets), negative spaces in maths,
  the exact widths of table columns (estimated from their text), comments
  and tracked changes held in the app.
- LibreOffice shows the `&` of an equation array (`aligned`) as ∧. Word reads
  it as the alignment mark it is.
- Checked: every fixture against the ECMA-376 transitional schemas, and by
  eye in LibreOffice. Not yet opened in Word itself.
- To do in #52: reading the co-author's tracked changes and comments back.
  That needs the source position of each paragraph in the file, which the
  render tree doesn't carry yet (#132 needs the same).
