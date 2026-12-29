# Find papers

- **To:** `api.openalex.org`, `api.crossref.org` and
  `api.semanticscholar.org`; and, while "Let … word the search and screen the
  results" is ticked, the provider the user chose: Anthropic, OpenRouter,
  Gemini or a server on localhost.
- **When:** only when the user clicks "Find papers" (or presses Enter in the
  question). Add then looks the paper's DOI up at doi.org, like any other
  reference ([doi-lookup.md](doi-lookup.md)), and, while "Add papers to
  Zotero" is ticked, gives the paper to Zotero on this computer
  ([zotero-plugin.md](zotero-plugin.md)).
- **Sends:** to the indexes, the search words: the question's keywords, or
  the searches the model made of it; to OpenAlex also its key, if the user
  entered one. To the provider, the question and the titles, authors, venues
  and abstracts of the papers found. Never the document.
- **Why it is allowed:** ADR 0057.
