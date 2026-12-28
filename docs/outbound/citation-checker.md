# The citation checker

- **To:** `api.crossref.org`, and the provider the user chose: Anthropic, OpenRouter, Gemini or a server on
  localhost.
- **When:** only when the author clicks "Check citations".
- **Sends:** to Crossref, each cited DOI, for retraction notices. To the
  provider, only for a document the user allowed the assistant to read: each
  citing sentence with its source's abstract, annotations and closest passages.
- **Why it is allowed:** ADR 0039.
