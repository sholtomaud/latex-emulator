# DOI lookups by the assistant and agents

- **To:** doi.org, and the registration agency it redirects to.
- **When:** the assistant's model calls `verify_doi` while answering the
  user's message.
- **Sends:** that DOI, and nothing from the document.
- **Why it is allowed:** ADR 0008 (the lookup) and ADR 0053 (the command).
