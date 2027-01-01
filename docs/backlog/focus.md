# Priorities and check-ins

What to focus on, and the assistant looking at how the document is tracking. How
these files work: [backlog.md](../backlog.md). ADRs 0095 to 0099.

## In progress

The logic came first, in files of its own. Now one stack of PRs puts it in the app:

- **Long changes** (#264), done: Show all on a change's card.
- **Finished comments** (#262, ADR 0098), done: the assistant finishes with a comment
  by a tool, and nothing in it waits for a decision then.
- **What the assistant did, in words** (#261, ADR 0097), done.
- **The top 3 and Needs your answer** in the chat panel (#263, ADR 0095), done.
- **Check-ins** (#265, ADR 0096), done: the switch and the limit in the assistant's
  settings, and what changed since the last visit, which needs no model.
- **What the author says, shared** between the chat, the comments and the reviewer
  (#276, ADR 0099), done.

## Next

- Nothing is planned. What use shows: the check-ins' thresholds, and whether the other
  model features should get what the author has told the assistant (ADR 0099).

## For AGENTS.md

- §5: "`focus/`: what to focus on, as one ranked list (ADR 0095; pure, tested)" and
  "`check-in/`: how the document is tracking, and asking a model within a limit
  (ADR 0096; pure, tested)". In `assistant/`: "`action-lines.ts`: what the assistant
  did, in words (ADR 0097)". Under `components/`: "`focus-list/`: the top 3 over the
  chat, and what needs an answer" and "`check-in-settings/`: the switch for check-ins,
  and their limit" and "`shared-notes/`: what the author has told the assistant". In
  `assistant/`: "`shared/`: what the author has told it, in every part of the app (ADR
  0099)".
