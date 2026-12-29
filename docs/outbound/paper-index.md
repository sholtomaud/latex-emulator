# The index of your papers

- **To:** our Zotero plugin on `127.0.0.1:23119`, and the embedding server
  the user set, which can only be on this computer (`localhost` or
  `127.0.0.1`). When a model searches the index with `recall_papers`: the
  provider the user chose for the assistant, or the outside agent that
  called it.
- **When:** when the user clicks "Index my papers"; and, once papers are
  embedded, when they ask a question in "Ask your papers". When the
  assistant or the reviewer calls `recall_papers` while doing what the user
  asked, or an outside agent the user let read the library does.
- **Sends:** to the plugin, the titles (or authors and years) of the
  library's entries, to find them and read their text. To the embedding
  server, the passages of those papers, and the question. To the provider or
  agent, at most 20 passages for each call, with their papers' titles,
  authors, years and keys. Otherwise nothing leaves the computer. The
  document is never sent from here.
- **Why it is allowed:** ADR 0057; ADR 0025 (the assistant's tools) and
  ADR 0054 (permission for each agent).
