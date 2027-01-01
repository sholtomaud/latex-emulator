# The reviewing agent

- **To:** the provider the user chose: Anthropic, OpenRouter, Gemini or a server on
  localhost.
- **When:** only for a document the user allowed the assistant to read, and
  switched on ("Review as I write") or asked to review.
- **Sends:** one changed paragraph at a time, with its neighbours and comment
  threads.
  With them, what the author has told the assistant about that document (at most 20
  short notes) and the last five suggestions they rejected.
- **Why it is allowed:** ADRs 0025 and 0099.
