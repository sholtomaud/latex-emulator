# The model checks

- **To:** the provider the user chose: Anthropic, OpenRouter, Gemini or a
  server on localhost.
- **When:** only when the author clicks "Check the writing" or runs
  [the submission pass](submission-pass.md), and only for a document they allowed the assistant to read.
- **Sends:** one passage at a time; in a short document, one passage can be
  all of it. An answer that fails a check is sent back once with the reason.
  A passage already checked isn't sent again until it changes. The author can
  switch each of these off under "What to check".
  - Numbers: each passage with numbers, what the rules found in it, and up to
    five tables or other passages it refers to.
  - Notation: each passage with a symbol the rules find suspect, what they
    found, and up to five other passages that use the symbol.
  - Grammar: each paragraph, with its section's title.
  - Clarity: each paragraph.
  - Claims: each paragraph, with its section's title. Each paragraph of the
    abstract and the conclusion goes with the claims found in the rest of
    the paper, in its own words, up to 150 of them.
  - Flow: each section, or a long one in parts of up to 12 paragraphs, with
    the end of the paragraph before it. Then the paper's reverse outline
    (the model's own line for each paragraph) with the full text of the
    abstract, introduction and conclusion.
  - Argument: each section, in the same parts, with the reverse outline's
    lines for the sections before it.
  - House style: each paragraph, with the style profile's guidance, when the
    document's profile has any.
- **Why it is allowed:** ADRs 0050, 0063, 0064 and 0071.
