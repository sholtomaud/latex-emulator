# 0092: Replying to the assistant on its changes

Status: accepted (January 2027). Issue: #255.

## Context

The assistant's comments can be answered (ADR 0083). Its tracked changes
(ADR 0035) had only Accept and Reject, and the edits it proposes in the chat
(ADR 0034) only Apply and Dismiss. An author who wanted to know why, or other
words, had to take it or leave it.

## Decision

- **Each of the assistant's tracked changes has a reply box** on its card. The
  assistant answers on the card. The author's own changes and a co-author's
  have none: there is nobody to answer.
- **The discussion is a comment thread that names its change** (`change`), so
  replying, Stop, Try again, storage and backups are those of comments. It
  begins with what the assistant did, so that it can be read without the change.
  While the change waits, only the change's card shows it. The Plan view also
  lists it, under its section, with the other comments.
- **The assistant can offer other words** with a tool it gets only there,
  `change_revise`. They replace the change's text, in one undo step, and the
  change goes on waiting with what was there before. It can't accept, reject or
  edit anything else. A new citation must exist, as in any edit (ADR 0034).
- **Accepting or rejecting closes the discussion and keeps it**, as a resolved
  comment: why a passage was settled as it was is worth finding later, and the
  assistant reads it when it reads the comments. It stops any answer under way.
  Undoing a rejection opens it again.
- **An edit proposed in the chat is answered in the chat.** Its reply box sends
  the chat's next message, which says which edit it is about. The edit waits,
  and a revised one is a new card.

## What is sent, and when

Reply on a change sends what Reply on a comment does, with the change's text
before and now. Reply on an edit in the chat is a chat message.

## Consequences

- The assistant needs permission to read the document, and a model with tools,
  to answer on a change. Otherwise the reply is kept and the card says why.
- Text the author typed inside the change is replaced too when the assistant
  rewords it. Undo brings it back.
- Applying a revised edit in the chat leaves the first one without its text. Its
  card says so.
