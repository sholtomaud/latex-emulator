# 0061: Archived copies of cited links and of versions

## Context

Web pages that a paper cites disappear within years, and a deposit in one
repository is one copy (#75). The Internet Archive keeps both kinds of thing,
but not all of it answers a web page: `web.archive.org`, which saves pages,
sends no CORS header, and `archive.org`, which looks them up, does.

## Decision

**Cited links** are the `\url` and `\href` commands and the `url` fields of
the entries the document cites. DOIs, archived copies, private addresses and
addresses with a password in them are left out.

- **Looking up** a link's latest copy uses the archive's availability API,
  when the author clicks.
- **Dead links.** A browser can't ask another site whether a page still
  exists, so the archive's reference checker (IARI) is asked. It is a
  research service. A link is called dead only for a missing domain, a 404 or
  a 410 that its second checker doesn't contradict. When it doesn't answer,
  the app says it couldn't tell.
- **Saving** opens Save Page Now in a new tab. It needs no key, and the author
  sees the result, including a page that can't be saved.
- **The copy is kept in the entry**, as `archiveurl` and `archivedate`.
  BibTeX styles ignore fields they don't know, so the document still compiles
  and its reference list doesn't change. The rest of the file isn't touched.
  For a link in the text, the copy's address can be inserted.

**A version** becomes an item through archive.org's own upload page, opened
with its form filled in, rather than through the archive's upload API:

- it isn't known that the API answers web pages;
- the app needs no archive.org key;
- an item is public at once and its uploader can't delete it, so the author
  should see it before sending.

The author then has the app look the item up. The app keeps the link only
when the item holds the version's exact `.tex`, by its SHA-1, which is what
the archive lists.

The CSP's `connect-src` gains `archive.org`.

## Consequences

- None of this has been tried live: the development sessions can't reach the
  archive. The tests use a stand-in written from its documentation.
- If the reference checker is retired, only the dead-link check stops.
- A page saved a moment ago can take a while to be listed, so **Check again**
  may still show the older copy.
