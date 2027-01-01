# 0095: What to focus on

Status: accepted (January 2027). Built in `src/focus/` and
`src/components/focus-list/`. Issue: #263.

## Context

A real question from the assistant looks the same as a one-word edit. Comments,
tracked changes, errors and the plan are each in a place of their own, and nothing
says which matters most.

## Decision

- **One list, worked out and never stored**, from the open comments, tracked
  changes, errors and empty sections. It can't fall out of step with them, and it
  needs no model and no key.
- **The order is fixed by kind:** a question only the author can answer, errors, a
  co-author's comment, a suggestion to approve, a section suggested for the plan,
  routine edits, a section with no text. Within a kind, document order.
- **Routine edits are one entry** with a count, and so are errors. Forty edits
  can't push a question out of sight.
- **A question** is a comment whose last message is the assistant's and asks one,
  outside quotation marks. This reads the wording, so it can be wrong. A
  suggestion phrased as a question is then ranked higher than it should be, never
  hidden. If that happens often, the assistant can mark its questions instead.
- **Top 3 in the chat panel**, above the conversation, and can be folded away. Each
  says what it is, why it matters and which section it is in, and selects its text.
- **Needs your answer** is the same list without errors, edits and unwritten
  sections. Next and Previous go round it. Each can be answered right there, with
  the comment's own Approve, Reject and Reply. An answer given there moves the editor
  and the keyboard on to the next one; settling a comment in the text leaves the author
  where they are.
- A comment the assistant is working in is left out until it has answered.

## Alternatives

- **Asking a model to rank everything.** It costs tokens each time, and nothing
  would show without a key. A check-in can reorder the list instead (ADR 0096).
- **Ranking by age.** Stepping through would jump about the document.

## Consequences

- The panel needs room at the top of the chat. Folded, it is one line.
- Readiness (ADR 0050) still counts findings by section; this ranks them across
  the document.
