# Approve and Reply on the assistant's comments

- **To:** the provider the user chose for the chat: Anthropic, OpenRouter,
  Gemini, their Azure OpenAI resource or a server on localhost. The assistant may
  look things up as in the chat: [assistant-chat.md](assistant-chat.md).
- **When:** the user presses Approve, Reply or Try again on a comment the assistant
  has written in, in a document they allowed it to read. Reject sends nothing.
- **Sends:** the document, and that comment: the text it is on and its messages.
- **Why it is allowed:** ADR 0083.

Suggest a plan, in the Plan view, sends a message in the chat, as
[assistant-chat.md](assistant-chat.md) says. Approving a suggested section sends
nothing. Write it sends what Approve does (ADR 0084).
