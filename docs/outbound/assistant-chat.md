# The writing assistant's chat

- **To:** the provider the user chose: Anthropic, OpenRouter, Gemini or a server on
  localhost.
- **When:** only when the user sends a message.
- **Sends:** the user's messages, and the document's source only for a document
  they allowed the assistant to read. With it, what they have told the assistant about
  that document (at most 20 short notes) and the last five suggestions they rejected.
- **Why it is allowed:** ADRs 0023 and 0099.
