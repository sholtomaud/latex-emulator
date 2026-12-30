# 0083: Approve, Reply and Reject on the assistant's comments

Status: accepted (December 2026). Issue: #234.

## Context

The assistant leaves its suggestions as comments (ADR 0025), but a comment had
only Resolve and Reply, and a reply reached nobody until the paragraph was next
reviewed. An author who typed "Approved" got no answer. The assistant, knowing
no better, asked for approval in the chat, away from the comments.

## Decision

- **Approve** asks the assistant to make the change it suggested, with what the
  author typed. Its edits are tracked changes (ADR 0035), recorded whether or
  not tracking is on, so approving the idea is not accepting the words. Then it
  says in the comment what it did.
- **Reply**, in an open comment the assistant has written in, has it answer
  there. It gets no way to edit: only Approve changes the text.
- **Reject** adds the reason, closes the comment and sends nothing. The model
  sees rejected comments when it reads the threads, and is told not to repeat
  them.
- **What waits for a decision** is worked out, not stored as a status: the
  assistant's last message made no change to the text. A message records how many
  changes were made with it (`edits`). So a question back, or a failed attempt,
  can still be approved.
- **One comment at a time**, in the order asked, so that each reads the text the
  last one left. Several can be approved without waiting. Opening another
  document stops them all, and an edit under way is then not made.
- **The comment stays open** after the change. The author closes it: the edit may
  still be rejected, and the conversation is about it.
- **It works in that comment only.** Its last message is its reply, so it needs no
  comment tools, and it can read Zotero but not change it.

## What is sent, and when

Pressing Approve, Reply or Try again sends the document and that comment to the
chat's provider, only where the author let the assistant read the document.
Otherwise the comment says what is missing: a reply is kept, and an approval is
not given.

## Consequences

- Replying to the assistant's comments now costs a request. This includes comments
  from the citation checker and the other checks, which are the assistant's too.
- The model needs tools. Without them the comment says so.
- A comment of the author's own is still answered only by the reviewer.
- The article's plan (#235) can be settled with the same three buttons.
