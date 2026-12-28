# The index of your papers

- **To:** our Zotero plugin on `127.0.0.1:23119`, and the embedding server
  the user set, which can only be on this computer (`localhost` or
  `127.0.0.1`).
- **When:** when the user clicks "Index my papers"; and, once papers are
  embedded, when they ask a question in "Ask your papers".
- **Sends:** to the plugin, the titles (or authors and years) of the
  library's entries, to find them and read their text. To the embedding
  server, the passages of those papers, and the question. Nothing leaves the
  computer, and never the document.
- **Why it is allowed:** ADR 0057.
