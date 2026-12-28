# The reviewing agent

- **To:** the provider the user chose: Anthropic, OpenRouter, Gemini or a server on
  localhost.
- **When:** only for a document the user allowed the assistant to read, and
  switched on ("Review as I write") or asked to review.
- **Sends:** one changed paragraph at a time, with its neighbours and comment
  threads.
- **Why it is allowed:** ADR 0025.
