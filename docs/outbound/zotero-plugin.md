# Our Zotero plugin

- **To:** `127.0.0.1:23119`, on the user's own computer.
- **When:** only after the user opens the plugin's section, clicks Connect or
  searches Zotero (the References search or the opt-in typeahead, with a
  connection made); when the assistant's model calls a Zotero tool; and, once
  connected, when the assistant suggests a citation the library lacks or the
  author opens an undefined citation's quick fixes. Also when the user
  answers an agent's suggestion or adds an item to Zotero.
- **Sends:** the pairing request, the plugin's token and the search text; a
  tool call's arguments; a missing citation's author and year; the answer to
  a suggestion; the item to add. The app pairs asking for `read`,
  `write-notes`, `suggest` and `write-items`. To add an item by its
  identifier, Zotero itself asks its usual services (Crossref and others).
- **Why it is allowed:** ADR 0024, ADR 0024 §8 (suggestions, new items), ADR 0025 (tool calls), ADR 0034 (missing
  citations).

The plugin checks `Host`, `Origin` and the token on every request.
