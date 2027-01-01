# 0097: What the assistant did, in words

Status: accepted (January 2027). Built in `src/assistant/action-lines.ts`. Issue: #261.

## Context

The chat prints each tool call and the start of its result: names, ids and JSON.

## Decision

- **A line for each action**, such as “Replied to 3 comments”. The same action in a
  row is one line, and comments are counted once each, however often replied to.
- **Each comment touched is a link** to it. One that is gone has no link, and says so.
- **What is done between two things the assistant says is one run**, however many
  rounds of calls it took. A proposed edit keeps its own card.
- **A failure has its own line**, “Couldn’t reply to a comment”, with the reason when
  it is one an author can act on. What the tool told the model is not shown.
- **The calls are kept** behind the line, for checking what an assistant did.
- **A table of words by command name**, next to the chat rather than in the command
  layer. Outside agents and hosts have the commands' own titles. A tool not in the
  table, such as an extension's, reads “Used “its name””.

## Consequences

- A new command needs a row in the table, or it gets the plain fallback.
- Conversations saved before this read the same way, since nothing new is stored.
