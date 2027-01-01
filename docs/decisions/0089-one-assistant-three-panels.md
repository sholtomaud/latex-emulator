# 0089: One assistant, in three panels named by their job

Status: accepted (January 2027). Issues: #249, #250, #254.

## Context

The chat, the plan's comments and the cards beside the page were all signed
"Assistant", and each opened in a different way, one from the corner where an
app puts the account and settings. A reader couldn't tell where a comment came
from, or where to answer it.

## Decision

- **The panels are named by their job**: Chat, Plan and Review
  (`src/assistant/roles.ts`). There is one assistant behind them, not three
  characters. It signs "Assistant (Review)", so an AI's comment is never taken for
  that of a person, whom a shared link calls "Reviewer" when they give no name.
- **A group of buttons in the toolbar** opens each panel. Review is the comments
  and changes: the cards beside the text, or the Comments view where there is no
  room or nothing to put there yet.
- **The role is where the work was asked for.** What the plan's box asks the chat
  for is signed Plan. The reviewer and every check sign Review. In a thread, the
  assistant answers in the role it last had there.
- **A message or a tracked change keeps its role** beside `author: 'assistant'`, so
  what the assistant may do (ADR 0025, 0083) doesn't depend on it. Changes made in
  two roles never merge into one.

## Consequences

- Comments and changes from before this have no role and still say "Assistant". So
  do those of outside agents and extensions, which put their own name in the text,
  and a zettel's paragraph.
- An older version of the app that opens a newer backup drops the role and shows
  "Assistant".
- What the author says in one panel isn't yet known in the others, beyond the
  comments, which the chat can list.
