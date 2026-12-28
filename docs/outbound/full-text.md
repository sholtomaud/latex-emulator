# Read the full text

- **To:** `api.unpaywall.org` if the user gave an email address for it, else
  `api.openalex.org`. The other links open a new tab at the user's library,
  its proxy, or Google Scholar.
- **When:** when the user clicks "Find a free copy", or follows a link.
- **Sends:** to Unpaywall, the work's DOI and that email address; to
  OpenAlex, the DOI, and its key if the user entered one. A link holds the
  work's own details (title, first author, year, DOI, journal), and no
  referrer.
- **Why it is allowed:** ADR 0059.
