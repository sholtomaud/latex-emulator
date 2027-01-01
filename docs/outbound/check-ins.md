# Check-ins

- **To:** the provider the user chose: Anthropic, OpenRouter, Gemini, their own Azure
  OpenAI resource or a server on localhost.
- **When:** only for a document the user allowed the assistant to read and switched on
  ("Check in on progress"). By itself a minute after they pause, at most every 30
  minutes and only when enough has changed; or with "Check now". Never past the limit
  of tokens a month.
- **Sends:** the headings and which have no text, the number of words and the goal, what
  changed since the last check-in, and up to 20 entries of what is waiting, as the chat
  panel shows them: at most 6,000 bytes. Entries can quote the document and its
  comments. Never the paragraphs.
- **Why it is allowed:** ADR 0096.
