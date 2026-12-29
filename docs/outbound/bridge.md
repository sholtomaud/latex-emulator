# The local bridge for agents

- **To:** 127.0.0.1:23130, a program the user downloaded and runs on the
  same computer (ADR 0055).
- **When:** the user enters the code it shows under Assistant setup →
  Agents. From then on for the session, or each time the app opens if they
  ticked Remember.
- **Sends:** which commands the app has; the name of an agent the user
  adds; and, when an agent calls a command, its result. That can be the
  document's text, comments, references or Zotero items, or passages of the
  author's indexed papers ([paper-index.md](paper-index.md)), but only for a
  document on which the user let that agent read. What the agent then does
  with it, such as sending it to a model, is outside the app.
- **Why it is allowed:** ADR 0054 (permission for each agent and document)
  and ADR 0055.
