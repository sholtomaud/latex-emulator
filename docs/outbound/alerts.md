# Funding and tender alerts

- **To:** the app's own site, `/feeds/grants.json` and `/feeds/tenders.json`.
  No other host.
- **When:** for a document whose author ticked "Look for this document":
  then, and when that document is opened, at most every six hours.
- **Sends:** nothing but the request for the whole files. The keywords, and
  what matched, stay on the device. A link to an opportunity opens the
  official page only when clicked.
- **Why it is allowed:** ADR 0068.
