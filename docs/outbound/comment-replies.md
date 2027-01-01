# Approve and Reply on the assistant's comments and changes

- **To:** the provider the user chose for the chat: Anthropic, OpenRouter,
  Gemini, their Azure OpenAI resource or a server on localhost. The assistant may
  look things up as in the chat: [assistant-chat.md](assistant-chat.md).
- **When:** the user presses Approve, Reply or Try again on a comment the assistant
  has written in, in a document they allowed it to read. Reject sends nothing.
- **Sends:** the document, and that comment: the text it is on and its messages.
  With them, what the author has told the assistant about that document (at most 20
  short notes) and the last five suggestions they rejected.
- **Why it is allowed:** ADRs 0083 and 0099.

Reply on one of the assistant's tracked changes sends the same, with the change's
text before and now (ADR 0092). Reply on an edit proposed in the chat sends a chat
message.

Suggest a plan, in the Plan view, sends a message in the chat, as
[assistant-chat.md](assistant-chat.md) says. Approving a suggested section sends
nothing. Write it sends what Approve does (ADR 0084).
