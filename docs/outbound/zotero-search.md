# Zotero search and typeahead (without our plugin)

- **To:** Zotero's local API on `localhost:23119`, or `api.zotero.org`.
- **When:** the user searches Zotero from References or the command list (on
  Enter, not while typing); with the opt-in Zotero typeahead, while a
  citation key is typed; and, with the zotero.org library
  set up, when the assistant suggests a citation the library lacks or the
  author opens an undefined citation's quick fixes.
- **Sends:** the search text; for the typeahead, the citation key prefix being
  typed; for a missing citation, that key's author and year. Requests to the
  web library also carry the session-only API key.
- **Why it is allowed:** ADR 0009, ADR 0011 (typeahead), ADR 0034 (missing
  citations).
