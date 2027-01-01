# The page: rendering, changes, Word

Open work on the preview and PDF, track changes, comments, Word files. How these files work: [backlog.md](../backlog.md).

## In progress

- **Track changes and the review margin** (#55, #131, ADR 0035): done.
  Marks for both on the rendered page (#132, ADR 0043): done.
  Follow-ups: the agent pass that proposes tracked changes (#111), changes in project folders and shared
  links, and undo for Accept.
- **Revision pack** (#54, ADR 0044): done. A PDF with the changes since a
  version marked, and a response letter. Workspace backups don't hold the
  letter's points and replies yet.
- **Word round trip** (#52, ADRs 0038 and 0045): done. A co-author's
  tracked changes and comments come back as changes and comment threads.
  Follow-ups: try files saved by Word itself, formatting changes, edits to a
  table's rows and columns, and sending the document's own comments along.
  Workspace backups don't hold the remembered exports yet.
- **Accessible output** (#72, ADR 0046): done. Roles and labels for the
  tagged PDF, an accessible web page, and checks. Follow-ups: row headers in
  tables, contrast in PDF figures, other languages than English, and PDF/UA,
  which Chromium's print engine can't reach.

- **Replying to the assistant on its changes** (#255, ADR 0092): done.
- **Locked scrolling** (#251, ADR 0093): done, in the Plan and Comments views
  too. Follow-up: two-column pages are matched only roughly.
- **Moving and pinning the comments** (#252, ADR 0094): done. Follow-ups: dragging
  the panel, and its width.

## Deferred follow-ups

- Text rendering (ADR 0018): try `text-rendering: geometricPrecision` on
  the whole document. On the elsarticle addresses it made the CI image
  measure exactly what the host does; document-wide it may remove the
  pixel-rounding gaps (centred table cells, the algorithm ▷) and let the
  centred-line tolerance tighten. It changes every visual baseline.
- Optical sizes: TeX picks the design by size (cmr10 for `\footnotesize`
  and `\small` even in a 12pt document). Footnotes, the elsarticle
  addresses and footer do; the general size classes still inherit the
  document's design (LM Roman 12 in 12pt documents).
- Pseudocode (ADR 0016): `\listofalgorithms`; the package's numbering
  options (`section`, …); the older `algorithmic` package (`\STATE`);
  `\algdef`/`\algnewcommand`; `algorithm2e`; comments too wide for their
  line. The ▷ of a long comment drifts with the browser's whole-pixel
  glyph advances (declared `triangleGap`).
- Math: `\triangleright` outside `\Comment` uses Latin Modern Math's
  large U+25B7 (cmmi's is about half its size; the font has no U+25B9).
  `x_1, \dots, x_n` sets the ellipsis tighter than TeX's `. . .`.
- Fidelity measurement: switch the prose position checks in
  `print-fidelity.spec.ts` to the baseline probe the code-line check uses
  (glyph rects are rounded to whole pixels; ADR 0014), then tighten.
- Listings (ADR 0014): HTML/XML (tag mode), `breaklines`, `escapeinside`,
  `\lstinputlisting`, `aboveskip`/`belowskip` keys, `upquote`, `\color`
  styles (no xcolor yet), `\lstlistoflistings`, kerns inside flexible
  units, frames other than `single` measured against pdflatex.
- Figures (ADR 0013): `\includegraphics{` typeahead; an "Add image…" quick
  fix for a missing image (needs command-style fixes beyond ADR 0011's text
  edits); Exif resolution; Zotero attachments. (Project zip export: ADR 0015,
  phase A.)
- Tables (ADR 0012): floats without a blank line before them (LaTeX keeps
  the paragraph going); booktabs `\addlinespace`, `\specialrule`; floats
  only ever placed where written.
- Fidelity gaps declared in `print-fidelity.spec.ts`: `natbib-basic` line
  breaks (needs Knuth–Plass), `math-basic` after a `\sqrt` display.

## For AGENTS.md

- §5: `review-margin/` is the comments and changes, beside the editor, beside the
  page or at the window's edge (ADR 0094). §11: `localStorage` also holds "where
  the comments go".
- §5: `src/scroll-lock/` scrolls the editor and the page together (ADR 0093; pure,
  tested, and its browser wiring). §11: `localStorage` also holds "locked
  scrolling".
- §14, step 14: "✅ The assistant's tracked changes, and the edits it proposes
  in the chat, can be replied to; it can reword a change that waits (ADR 0092)."
  §5: `edit-reply/` is the reply box on an edit proposed in the chat.
- §14, step 13: "✅ The preview closes, stands alone, or is pinned, with a
  divider, and the panels make room in a narrow window (ADR 0022, #217)."
- §11, what `localStorage` holds: add "pane layout".

- §10: in an e2e test, find and measure text in the editor in one step
  (`selectWord()` in `e2e/support/editor.ts`): Monaco may redraw a line
  between two.
- §5: `src/revision/` is the marked-up PDF and the response letter (ADR 0044);
  `src/convert/symbols.ts` escapes prose for LaTeX.
- §5: `src/docx/` also reads a `.docx` back (ADR 0045). §11: the same Import
  button takes a co-author's `.docx`.
- §5: `src/accessible/` is the page's roles and labels, the accessible web page
  and its checks (ADR 0046). §6: `\includegraphics` takes `alt={…}`.
