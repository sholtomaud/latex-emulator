# The model checks

- **To:** the provider the user chose: Anthropic, OpenRouter, Gemini or a
  server on localhost.
- **When:** only when the author clicks "Check the writing", and only for a
  document they allowed the assistant to read.
- **Sends:** one passage at a time, never the whole document at once. An
  answer that fails a check is sent back once with the reason. A passage
  already checked isn't sent again until it changes.
  - Numbers: each passage with numbers, what the rules found in it, and up to
    five tables or other passages it refers to.
  - Notation: each passage with a symbol the rules find suspect, what they
    found, and up to five other passages that use the symbol.
  - Clarity: each paragraph.
  - House style: each paragraph, with the style profile's guidance, when the
    document's profile has any.
- **Why it is allowed:** ADRs 0050 and 0071.
