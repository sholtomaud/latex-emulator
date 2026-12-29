# The Zettels view

- **To:** our Zotero plugin on `127.0.0.1:23119`, on the user's own computer
  (see [zotero-plugin.md](zotero-plugin.md)).
- **When:** once connected, when the user opens the view or clicks Refresh; when
  they accept, reject, link or unlink a zettel; when they put one into the text
  and a work it cites isn't in the references.
- **Sends:** the plugin's token; the IDs or keys of the zettels acted on; the
  author and year of the work to look for. Nothing from the document, and not
  which paragraph a zettel is linked to.
- **Why it is allowed:** ADR 0070.
