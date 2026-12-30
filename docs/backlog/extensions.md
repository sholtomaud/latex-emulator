# Extensions and zettels

Open work on extensions and the zettel workspace. How these files work: [backlog.md](../backlog.md).

## In progress

- **Extensions** (#71, ADR 0069): built. To check: Firefox and Safari, where a
  loop in an extension may hang the app.
- **Zettels** (#64, ADR 0070): the view is built, with links to paragraphs, the
  graph, the inbox, putting a zettel into the text, and drafting zettels for a
  whole library. To check: the drafts of a real `llama-server` on a real library
  (mocked so far).

## Deferred follow-ups

- **A web service for an extension**: a permission naming the hosts, with the
  app making the request and `docs/outbound/` saying so.
- **A list of extensions to choose from, and signatures.**
- **Drafts of extensions**: loading one from a folder while writing it.
- **Extensions' commands in the editor's command palette.**
- **Zettel links in backups**: `latex-emulator-zettels` isn't in
  `src/workspace/backup.ts` yet.
- **Drafts from a work's full text**, a part at a time and then put together,
  where there is no abstract, mark or note.
- **Drafts for one collection**, and drafting again with a better model.
- **Write a new zettel in the app.** The plugin has `zettel_create`.
- **Dragging a zettel on a touch screen**: its button does the same.

## For AGENTS.md

- §5, after `commands/`: "`extensions/`: extensions (ADR 0069): the manifest,
  the frame their code runs in, and the app's own (`builtin/`)." At the top
  level: "`extensions/`: extensions that ship with the app, one folder each."
  Under `components/`: "`extensions-panel/`: the Extensions view" and
  "`extension-views/`: the side bar view of an extension". Under `docs/`:
  "`extensions.md`: how to write an extension".
- §5, after `extensions/`: "`zettels/`: the Zettels view's logic (ADR 0070):
  which paragraphs draw on which zettels, the graph, a zettel as a paragraph,
  drafts for a whole library (pure, tested), and its browser wiring." Under `components/`:
  "`zettels-panel/`: the Zettels view" and "`zettel-drafts/`: drafts for a
  whole library, in it".
- §14, step 14: "✅ Zettels beside the text (ADR 0070)."
- §9: "An extension's code runs in a sandboxed frame with no network
  (ADR 0069). Never run it, or put its markup, in the app's own page."
- §14, step 14: "✅ Extensions: checkers, commands, views, packs, styles and
  tools from others, in a closed frame (ADR 0069)."
- docs/backlog.md: a row "Extensions and zettels | extensions.md | K |
  0069–0070".
