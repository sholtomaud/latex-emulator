# 0086: TODO comments show in the plan

Status: accepted (January 2027). Issue: #253. Extends ADR 0084.

## Context

Authors leave `% TODO: …` comments in the LaTeX for work still to do. The plan
showed the sections and the comments on them, but not these.

## Decision

- **Each TODO shows under the section it is in**, read from the LaTeX each time
  (`src/plan/marked-comments.ts`) and never copied. Changing or deleting the
  comment changes the plan. Clicking one selects it in the editor.
- **What counts:** a LaTeX comment that starts with `TODO` or `FIXME`, in
  capitals, or in lower case with a colon after it. So "% todo lists are
  useful" isn't one, and neither is a TODO in the text, in `\verb`, in a
  listing, or after `\end{document}`.
- Those before the first heading, the preamble's included, show above the
  sections. They would otherwise be missing without a word.
- **A section that holds only comments is "not written".**
- **A section put after another goes after that one's marked comments** (TODOs,
  and the limits and goals of ADR 0049), so its own stay with it.

## Consequences

- A TODO that runs over several comment lines shows its first line.
- They are only shown. Ticking one off from the plan could come later.
- Nothing hides them yet: the way to clear one is to do it.
