# Internet Archive

- **To:** `archive.org`, without cookies or referrer.
- **When:** when the user checks the links their document cites (all, or one
  again), or clicks "Check that it’s there" for a version's item.
- **Sends:** for each link, its address, to look up its archived copy and
  whether it still answers. For an item, its name.
- **Links the user opens:** "Save a copy" opens `web.archive.org/save/` with
  the page's address, which asks the archive to save it. "Open archive.org’s
  upload page" carries the item's suggested name, the title, abstract, authors,
  keywords, licence, the version's number, date and SHA-256, and its DOI. The
  user picks the files and uploads them on that page.
- **Why it is allowed:** ADR 0061.
