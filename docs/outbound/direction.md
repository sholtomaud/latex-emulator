# Direction advisor

- **To:** `api.openalex.org`; and the app's own site for
  `/feeds/grants.json`, `/feeds/tenders.json`, `/feeds/consultations.json` and
  `/feeds/journals.json`.
- **When:** only when the user clicks "Look" under "Where this work could
  matter".
- **Sends:** to OpenAlex, the keywords in the box, which the user can edit
  first, the ids of the journals it named, and the user's OpenAlex key if they
  entered one. Never the document. To the app's own site, nothing but the
  request for whole files.
- **Why it is allowed:** ADR 0068.
