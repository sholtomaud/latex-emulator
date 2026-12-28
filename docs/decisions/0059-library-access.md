# 0059: Full text through the university library

Status: accepted (December 2026, part of #63).

## Context

A researcher's access to papers runs through their library, which offers a
link resolver (OpenURL), usually a proxy (EZproxy), and a search system.
Google Scholar is wanted beside it, but has no API, and scraping it breaks
its terms.

## Decision

- **Links, not requests.** Each work of the `.bib` library, and each paper
  found (ADR 0057, 0058), has links to follow:
  - **Your library:** the resolver's address with the work described in
    OpenURL 1.0 (Z39.88-2004), by DOI, ISBN, title, journal and pages.
  - **Publisher, by proxy:** the DOI through EZproxy's `login?url=`.
  - **Google Scholar:** a search for the DOI, or for the exact title.
    Scholar's own library links then show the subscribed copy. References
    come from Scholar as a BibTeX export, through Import .bib.
- **A free copy on request:** Unpaywall, if the user gives the email address
  it asks its callers for. Without one, OpenAlex, which carries the same
  locations. We never put an address in for them.
- **Settings are a small preference** of this browser: the resolver's and
  proxy's addresses and the email. Only `http(s)` addresses are taken. They
  are not secret. An institution's policy file (#68) can set them later.
- **CSP:** `connect-src` gains `https://api.unpaywall.org`.

## Consequences

- Library search systems (Primo, EBSCO, WorldCat) are left out: each needs a
  library's own endpoint, and mostly a key, to build and check against. #63
  stays open for them.
- **Not checked live:** Unpaywall, OpenAlex and any real resolver or proxy.
  The development sandbox can't reach them.
- A proxied DOI works only where the library has doi.org in its proxy's
  configuration. The resolver's link doesn't depend on it.
