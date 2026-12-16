# 0030: Paste anything in as LaTeX

## Context

Most of the people this app could serve don't write LaTeX yet (#88). Their
drafts are in Word or Google Docs, or in a chatbot's answer in Markdown.
Pasting those as plain text loses headings, emphasis, lists and tables, and
leaves `%`, `&` and `_` to break the document. Browsers put `text/html` on
the clipboard for rich text and `text/plain` for everything. Pandoc does
this conversion well, but it isn't a browser API, and a WASM build of it
would cost several megabytes and a dependency (AGENTS §2).

## Decision

- **Our own converters, in `src/convert/`** (pure and tested in Node):
  - `html.ts` converts HTML. It handles headings (the highest one used
    becomes `\section`), paragraphs, bold, italic, underline and monospace,
    whether from tags or from inline `style` (Google Docs uses
    `font-weight:700` spans inside a `font-weight:normal` `<b>`). It also
    handles lists, Word's list paragraphs (`mso-list`, with the typed
    bullet dropped), links as `text (\url{…})`, line breaks, block quotes,
    tables (`tabular`, a rule under a header row, `\multicolumn` for
    `colspan`) and `<pre>` as `verbatim`. Maths that carries its TeX
    source, as KaTeX and MathJax do in a MathML `annotation`, becomes `$…$`
    or `\[…\]`. Scripts, styles, images, forms and Office's `o:` elements
    leave nothing behind.
  - `markdown.ts` converts CommonMark's common core: headings, emphasis,
    code, links, nested lists, block quotes, fenced code as `verbatim`, and
    GFM tables. Maths is kept as written. `$…$` counts as maths only with
    no space inside its ends and no digit after it (Pandoc's rule), so
    "$5 or $10" stays money. `$$…$$` becomes `\[…\]`, as lint asks.
  - `escape.ts` escapes the ten special characters. It writes curly
    quotes, dashes and "…" the LaTeX way (` ``…'' `, `--`, `---`,
    `\ldots{}`), which is also what the lint rules want.
  - The output uses only commands the emulator supports and that compile
    with pdflatex. `\url` needs url or hyperref, and the missing-package
    lint (ADR 0029) offers to add it.
- **When a paste is converted** (`paste.ts`):
  - Never for Monaco's own copies, which carry `vscode-editor-data`.
  - Markdown, recognised by a heading, bold, a code fence, a link, a table
    or a list of two or more items, is converted from the plain text. This
    is also what a chatbot's copy button gives. Pasting it as HTML would
    lose the maths source.
  - Otherwise `text/html` is converted, unless the plain text is LaTeX
    source (`\section`, `\begin{…}`, `\item`…) or the conversion is the
    plain text unchanged.
- **Safety** (AGENTS §9). `DOMParser` parses the HTML into a detached,
  inert document: no scripts run and no images load. `dom-tree.ts` copies
  it into a plain tree, and nothing from it is ever inserted into the page.
- **Undo gives the plain text.** The editor catches the paste on its host,
  before Monaco does. It pastes the plain text, adds an undo stop, then
  replaces that text with the LaTeX. A notice says where the text came
  from and that Ctrl/⌘+Z gives the plain text instead.

## Consequences

- A draft from Word, Google Docs or a chatbot pastes as a reasonable LaTeX
  document. It is a starting point, not a perfect conversion.
- Not converted yet: images inside pasted rich text (an image on its own
  still pastes into Images, ADR 0013), footnotes, Word's equations
  (OMML), and superscripts and subscripts (`\textsuperscript` isn't in
  the emulator's subset yet). Importing a whole `.docx` or `.md` file
  through the same converters is a follow-up.
