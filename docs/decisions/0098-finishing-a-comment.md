# 0098: When the assistant is finished with a comment

Status: accepted (January 2027). Issue: #262.

## Context

What waits for a decision is worked out from the last thing the assistant said
(ADR 0083): a message that made no change is a suggestion. So “Closing this thread”
was one too, and kept its Approve and Reject. Answering in a comment, the assistant
also had no way to close it, only to say so.

## Decision

- **Finishing is something it does, not something it says.** In a comment it has
  `thread_finish`; from the chat and the reviewer, `comment_reply` takes `finished`.
  Its words are never read for it.
- **The message is marked `done`.** Nothing in that comment waits for a decision then.
  If the author replies, the assistant answers, and that may be a new suggestion.
- **A comment it opened closes**, and can be reopened in the Comments view. One that the
  author or a co-author opened stays open: only the author closes it, as before.
- **Not where something still waits:** a comment about a tracked change (ADR 0092), one
  whose answer made a change, or an approved section that isn't written.
- It is told not to finish after answering a question while its suggestion stands, or
  the answer would close out of sight.

## Consequences

- A model that says it is closing a comment and doesn't call the tool leaves it as it
  was. Reject or Resolve closes it.
- Comments from before this stay as they were.
