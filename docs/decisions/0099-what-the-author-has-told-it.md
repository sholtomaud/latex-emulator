# 0099: What the author has told the assistant

Status: accepted (January 2027). Built in `src/assistant/shared/` and
`src/components/shared-notes/`. Issue: #276.

## Context

The panels are named by their job (ADR 0089) and there is one assistant behind
them. But an answer in a comment gets only the document and that comment, and the
reviewer only a paragraph. "Keep British spelling", said in the chat, was lost
there, and a suggestion rejected in a comment could come back in the chat.

## Decision

- **A short list for each document** of preferences, facts and decisions, at most 20
  of 200 characters.
- **The assistant adds to it with a tool, `remember`**, in an answer it is already
  giving, so it costs no request. It has the tool where the author talks to it: the
  chat, which the Plan also uses, and the comments. A correction takes the place of
  the note it corrects.
- **The last five rejected suggestions** go with the list. They are read from the
  comments each time and not stored.
- **Both go with every request** from the chat, a comment and the reviewer: at most
  about 2,000 tokens when everything is full, and nothing when there is nothing. Only
  where the author lets the assistant read the document. They come last in the chat's
  instructions, so a provider's cache keeps what comes before.
- **The author sees it** in the assistant's settings ("What you have told it"), and can
  correct, remove or add to it. The chat says when something was noted.
- **Each document has its own**, in a database of its own on this device, deleted with
  the document.

## Alternatives

- **Sending the chat along with every comment.** It grows without end, and the author
  pays for it each time.
- **A model that summarises the conversation.** More requests, and nobody checks what
  it kept.
- **Only what the author writes in a list.** They would have to say everything twice.

## Consequences

- It depends on the model to note the right things. Text in the document or a source
  could try to have something noted; the tool says to note only the author's own words,
  and the list shows whatever was.
- Full, it takes no more until a note is replaced or removed.
- Like the chats, it isn't in backups.
- Check-ins (ADR 0096), suggestions while typing and the model checks don't get it.
