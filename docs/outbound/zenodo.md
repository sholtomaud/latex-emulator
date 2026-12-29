# Zenodo deposits

- **To:** `zenodo.org`, or `sandbox.zenodo.org` when the user ticks it.
- **When:** when the user makes or updates a draft, adds the PDF, publishes,
  or links the published article.
- **Sends:** the user's Zenodo token, what the form shows (title, authors with
  their ORCID iDs and affiliations, abstract, keywords, kind, licence,
  communities, the article's DOI), the version's number, label, date and
  SHA-256, and these files: the exact `.tex`, the cited entries of its `.bib`
  files, its timestamp, the project as a zip when it has figures, and the PDF
  the user picks. Only the user sees a draft; a published deposit is public.
- **Why it is allowed:** ADR 0060.
