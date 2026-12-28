# The submission pass

- **To:** the provider the user chose for the assistant, `doi.org`,
  `api.crossref.org` and `api.openalex.org`.
- **When:** only when the author clicks "Check it all". The provider is asked
  only about a document they allowed the assistant to read.
- **Sends:**
  - To the provider: the instruction with the titles of the document's
    sections. Then what [the model checks](model-checks.md) send, for the
    areas and sections the instruction names.
  - To doi.org: the DOI of each cited work.
  - To Crossref: the title and first author of a cited work whose DOI is
    wrong, to find the right one; and the DOIs of the cited works, for
    retraction notices.
  - To OpenAlex: what [the originality check](originality.md) sends.
- **Why it is allowed:** ADR 0064.
