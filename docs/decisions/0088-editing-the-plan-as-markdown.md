# 0088: The plan is edited as Markdown and saved to the LaTeX

Status: accepted (January 2027). Issue: #246. Extends ADR 0084, which stands: no
plan is stored.

## Context

The Plan view began with a box to ask the assistant for a plan. A plan is
something to write. ADR 0084 rejected a plan document as a second copy to keep in
step with the text, and the maintainer confirmed that.

## Decision

- **Edit plan shows the whole plan as Markdown**, worked out from the LaTeX
  (`src/plan/outline-edit.ts`): `#` for a section, `##` for a subsection, and under
  each the author's note (ADR 0087). Asking the assistant moves below it, folded.
- **Saving makes the LaTeX say the same**, as one undo step. Sections are added,
  renamed, moved with their own text and its comments, given another level, and
  removed with their text. Nothing else is touched.
- **Before saving, it lists what it will do**, a line each, with how many words go
  with a section that is removed.
- **Which section is which** is told by the title. One whose title isn't in the
  text is taken for the section of its level that was in its place, renamed.
- **It refuses, and says why**, to move a section that has tracked changes (they
  would be settled unseen), or across `\appendix` or the bibliography. The result
  is read back before it is made: if it isn't the plan that was written, nothing
  changes.
- If the headings or notes change in the text during an edit, the plan isn't saved
  over them.
- **The assistant** reads the notes in the LaTeX. It suggests sections as before
  (ADR 0084), and changes to a note as a tracked change (ADR 0035).

## Consequences

- A section renamed and moved in one go reads as one removed and one added. The
  list says so before it is saved; saving twice, once for each, keeps the text.
- Comments on a removed section lose their text, as when it is deleted by hand.
- Undoing a move brings the text back; comments on it find their place again when
  the document is next opened.
- Other comments on lines just above a heading stay where they are.
- The assistant's suggested sections aren't in the Markdown until approved.
- What is written and not saved is lost on a reload.
