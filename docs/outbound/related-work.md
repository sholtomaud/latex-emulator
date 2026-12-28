# Related work

- **To:** `api.openalex.org`, `api.crossref.org` and
  `api.semanticscholar.org`; `api.datacite.org`; and the provider the user
  chose: Anthropic, OpenRouter, Gemini or a server on localhost.
- **When:** when the user clicks "Look now", or ticks "Keep looking as I
  write" for the document: then once, and again after a pause when its title,
  abstract, headings or claims have changed, at most every ten minutes. To
  DataCite, only when the user says which paper they repeat or extend.
- **Sends:** to the indexes, at most eight search words at a time, made from
  the title and abstract, and shown in the panel. To DataCite, that paper's
  DOI. To the provider, only for a document the user allowed the assistant to
  read: the title, abstract, the sentences that make claims, and the papers'
  titles and abstracts.
- **Why it is allowed:** ADR 0058.
