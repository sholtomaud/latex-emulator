# 0035: Track changes and the review margin

Status: accepted (December 2026). Issues #55 and #131.

## Context

Co-authors and supervisors expect Microsoft Word's review tools: edits
recorded as insertions and deletions to accept or reject, and comments in the
margin beside their text. The app had comments (ADR 0025), listed in the
side bar, and no tracked changes. The assistant and agent passes (#111) also
need a way to propose edits that the author settles.

## Decision

### 1. The text holds the changes; the record holds what was there

- The document's text always has every change in it. A change records the
  range of its new text (empty for a deletion), the old text, who made it,
  when, and an optional note. Accepting forgets the record; rejecting puts
  the old text back. The original is always recoverable.
- So the `.tex` is always plain LaTeX with no markup, and the preview, PDF,
  versions and downloads show the text **as if every change were accepted**,
  including the assistant's that are still waiting.
- The alternative, keeping the original text and applying changes on accept,
  would make the editor and the preview disagree with what was typed.

### 2. Recording

- Track changes is on or off per document: the toolbar button or
  Ctrl/⌘+Shift+E, as in Word. With it off, existing changes stay and move
  with the text.
- Edits by the same author that touch become one change. Typing back what
  was deleted leaves none. An edit inside someone else's change stays
  theirs; one that reaches beyond it becomes yours.
- A replacement is compared word by word (`diff.ts`), so a rewritten
  sentence marks the words that differ. If little is kept, it is one change.
- Undo and redo return to the changes as they were at that version of the
  text (Monaco's alternative version id). Accepting doesn't edit the text,
  so undo can't reverse it.
- `changes.suggest()` records an edit whether or not tracking is on, for
  agents; its changes form one group, settled together. `changes.edit()` is
  for an edit the user already approved: recorded only while tracking. The
  assistant's Insert uses it.

### 3. The margin

- Open comments and changes are cards beside the editor, level with their
  text and scrolling with it. Overlapping cards stack, and the one in use
  stays level.
- It is beside the **editor**, not the rendered page: comments and changes
  are ranges of the source, and the renderer doesn't record which source each
  piece of the page came from. Marks on the page are #132.
- It shows when there is something to show and the editor's pane is at least
  520 px wide. Otherwise, or when hidden, the Comments view has the same
  cards.

### 4. Storage

In IndexedDB, in a database of its own (`latex-emulator-changes`), and in
workspace backups. The record keeps the text its changes are in, so a
document changed elsewhere finds them again. Not in project folders, like
comments.

## Consequences

- A document can be downloaded or printed with changes still waiting. The
  marks and cards in the editor are the only sign.
- Changes from co-authors arrive once documents are exchanged (#110, #87);
  the record already has an author.
- The embeddable editor (ADR 0032) has no tracking or margin: they belong to
  the app.
