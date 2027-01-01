# Priorities and check-ins

What to focus on, and the assistant looking at how the document is tracking. How
these files work: [backlog.md](../backlog.md). ADRs 0095 to 0098.

## In progress

The logic is built and tested, and nothing in the app uses it yet. It was kept to
new files while the plan, toolbar and comments stacks were open.

## Next

Once those three stacks are on `main`, one PR each:

- **The top 3 and Needs your answer** in the chat panel (#263, ADR 0095).
- **What the assistant did, in words** (#261, ADR 0097): `assistant-panel.ts` uses
  `actionLines` in place of `callLine` and `resultLine`.
- **Finished comments** (#262): let the assistant close a comment it opened from
  inside it (`thread-run.ts`), and stop asking for a decision on one with nothing
  left to decide.
- **Long changes** (#264): Show all on a change's card.
- **Check-ins** (#265, ADR 0096): the switch, the limit and what is used;
  `stream_options.include_usage` and the usage passed on by `chat-client.ts`; a
  lock around the limit; records in an IndexedDB database of their own; and
  `docs/outbound/check-ins.md`.

## For AGENTS.md

- §5: "`focus/`: what to focus on, as one ranked list (ADR 0095; pure, tested)" and
  "`check-in/`: how the document is tracking, and asking a model within a limit
  (ADR 0096; pure, tested)". In `assistant/`: "`action-lines.ts`: what the assistant
  did, in words (ADR 0097)".
