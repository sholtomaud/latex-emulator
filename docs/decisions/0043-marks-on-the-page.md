# 0043: Source positions in the render tree, and marks on the page

Status: accepted (December 2026). Issue #132.

## Context

Comments and tracked changes were marked in the editor only (ADR 0035),
because the renderer didn't record which source each piece of the page came
from. Marks on the page must not move the text: its line breaks are
pdflatex's.

## Decision

### 1. The render tree can carry its sources

- `renderDocument(…, { sources: true })`. Text becomes a `#text` node with
  runs: this many characters came from that range, one for one, or as a
  whole where they differ ("—" from `---`). What is drawn as a whole (a
  formula, a figure, a citation, a line of a listing) carries a range.
- Text the document doesn't hold (the contents, a generated bibliography,
  heading numbers) has no source and is never marked.
- Off by default, and then the tree is exactly what it was. A test renders
  every fixture both ways and compares.

### 2. Marks that take no space

- Text is painted with the CSS Custom Highlight API, which can only change
  colours and underlines. Formulas and figures get a background or shadow.
- Deleted words aren't on the page. A caret stands where they were; the
  words are struck through on the card, and shown on hovering the caret.
  Setting them in the text would move every line after them. A marked-up
  copy with deletions in the text is a separate document (ADR 0044).
- A change to markup alone, which draws nothing, also gets a caret.
- All of it is under `@media screen`: marks never reach the PDF.

### 3. One set of cards

The review margin sits beside the page while marks are on and there is
room, and beside the editor otherwise, never both. Clicking a mark is
clicking its card.

The Marks button is shown only when the document has open comments or
changes. The choice is kept per browser.

## Consequences

- Browsers without the Highlight API still get carets, cards and marked
  formulas, but no marked text.
- While typing, the page keeps the old marks until it is drawn again.
