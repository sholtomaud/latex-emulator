# Communication kit

- **To:** the provider chosen in Assistant setup: the same hosts as the
  [assistant's chat](assistant-chat.md).
- **When:** the user presses Draft on a piece in the communication kit, and
  the assistant may read this document.
- **Sends:** the open document's LaTeX source without its comments (the first
  60,000 characters), what the user wrote about who should hear of it, and
  which piece to write.
- **Why it is allowed:** ADR 0062, ADR 0023.

"Open bsky.app with it" and "Open x.com with it" are links the user follows to
that site's own page, with the piece's text in the address. The site gets the
text when the link is opened, before anything is posted.
