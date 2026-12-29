# The originality check

- **To:** `api.openalex.org`.
- **When:** only when the author clicks "Check originality" or runs
  [the submission pass](submission-pass.md).
- **Sends:** the DOIs of the cited works whose text or abstract the app
  doesn't have, up to 50 in a request, to get their abstracts; and the
  user's OpenAlex key, if they entered one. Never the document: it is
  compared on this device.
- **Why it is allowed:** ADR 0064.
