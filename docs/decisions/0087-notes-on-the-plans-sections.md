# 0087: An author's note on any section is a comment in the LaTeX

Status: accepted (January 2027). Issue: #248. Extends ADR 0084.

## Context

Only a section the assistant had commented on had a box to write in. An author
planning an article needs to put down what any section should cover.

## Decision

- **Every section has Add note.** The note is kept in the LaTeX, one comment to a
  line, under the heading (and its `\label`):

      \section{Introduction}
      % plan: Why this matters.
      % plan: - the gap

  This is the form `% limit:` (ADR 0049) and `% goal:` already have. LaTeX never
  prints it, and it is saved, versioned, undone and exported with the text.
- **Saving one is the author's own edit**, one undo step, recorded as a change only
  while Track changes is on. No model is asked. Lines that stay aren't touched.
- It is added on a line of its own, never where it would hide text or another
  comment.
- Any `% plan:` comment in a section is its note, also one typed in the editor.

## Alternatives

- **A comment thread on the heading.** Its messages can't be edited or removed,
  and it stays in the browser: it would not reach a co-author with the `.tex`. It
  is also the wrong place for the plan as a document (#246), which needs the text
  under each heading to be part of the plan.

## Consequences

- Whoever gets the `.tex` can read the notes: a co-author, a reviewer with a shared
  link, and anyone once it is on arXiv. The arXiv report already warns that
  comments are published.
- The assistant reads them with the document, when it is allowed to read that.
- A `% plan:` comment before the first section isn't shown in the plan.
