# Drafting zettels from the library

- **To:** our Zotero plugin on `127.0.0.1:23119`, and the user's own model server
  on this computer (`localhost`, the address in Assistant setup). Never another
  provider, whatever the chat uses.
- **When:** the user clicks "See what it would do" (Zotero only), "Try 3 works" or
  "Draft for … works". Nothing starts by itself.
- **Sends:** to the plugin, its token, the keys of the works, and the drafts to
  put in the inbox. To the model, for one work at a time, its title, authors,
  year and abstract, the user's marks and comments, and their notes under it.
  Nothing from the document.
- **Why it is allowed:** ADR 0070 §6.
