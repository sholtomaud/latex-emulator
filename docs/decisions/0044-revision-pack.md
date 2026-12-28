# 0044: The revision pack: a marked-up PDF and a response letter

Status: accepted (December 2026). Issue #54.

## Context

A resubmission needs a copy with the changes marked and a letter answering
each reviewer's point. `latexdiff` does the first by writing a third LaTeX
file, which often doesn't compile: its markup lands inside arguments, maths
and tables. We hold every saved version and render our own pages, so we
don't need that file.

## Decision

### 1. Compare pages, not sources

- Both versions are rendered with sources (ADR 0043) and
  `src/revision/tree-diff.ts` compares the two render trees: blocks first,
  then the words inside blocks that match. The result is one page holding
  the new text, with `rev-ins`, and the old, with `rev-del`.
- What looks the same on the page is not a change: a comment, a reflowed
  source line, a renamed label, or a section, equation or citation that was
  only renumbered.
- A formula or a figure that changed is shown whole, old then new. Tables are
  compared cell by cell, listings line by line.
- It prints through the preview like every PDF (`compare` on a print
  request). Deletions take space, so its line breaks aren't pdflatex's.
  Additions are underlined and deletions struck through, not only coloured,
  so they can be told apart in black and white.
- The older side can be any saved version, or the text before the tracked
  changes. The default is the version last labelled as submitted.

### 2. A letter tied to the changes

- Points come from a pasted report, split at its numbered comments, or from
  the comments that came back in a shared link (ADR 0031). The author can
  remove a point; nothing in a report is dropped silently.
- Each point has a reply and links to changed passages. A link remembers the
  passage's text before and after, not its position, and still finds it when
  one of the two sides has been edited since. A link that finds nothing is
  counted in the dialog as no longer there.
- The letter is standard LaTeX, downloaded as `.tex` or printed as a PDF. It
  quotes each linked change as the manuscript now reads. A point without a
  reply says so in the letter.

### 3. Drafts by the assistant

- Only on "Draft reply", and only for a document the author let the
  assistant read. It sends one point, the author's notes in the reply box,
  and the linked passages before and after (without links, up to 25 changed
  passages) to the provider chosen for the chat. Never the whole document.
- The model is told to write `[AUTHOR: …]` where the passages don't show an
  answer, and never to invent work. The draft lands in the reply box, to be
  edited.

### 4. Its own database

Points, replies and links are kept in `latex-emulator-revisions`
(IndexedDB), one record per document, and removed with the document.

## Consequences

- Workspace backups don't hold the letter's points and replies yet. The
  letter's `.tex` is the copy to keep.
- A reply is plain text with `$…$` formulas. Other LaTeX in it is escaped.
- A change that draws nothing, such as a new `\label`, is not in the PDF.
