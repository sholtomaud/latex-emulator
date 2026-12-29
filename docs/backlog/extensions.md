# Extensions and zettels

Open work on extensions and the zettel workspace. How these files work: [backlog.md](../backlog.md).

## In progress

- **Extensions** (#71, ADR 0069): built. To check: Firefox and Safari, where a
  loop in an extension may hang the app.

## Deferred follow-ups

- **A web service for an extension**: a permission naming the hosts, with the
  app making the request and `docs/outbound/` saying so.
- **A list of extensions to choose from, and signatures.**
- **Point `extensionsAllowed()` at the policy file** (#68).
- **Drafts of extensions**: loading one from a folder while writing it.
- **Extensions' commands in the editor's command palette.**

## For AGENTS.md

- §5, after `commands/`: "`extensions/`: extensions (ADR 0069): the manifest,
  the frame their code runs in, and the app's own (`builtin/`)." At the top
  level: "`extensions/`: extensions that ship with the app, one folder each."
  Under `components/`: "`extensions-panel/`: the Extensions view" and
  "`extension-views/`: the side bar view of an extension". Under `docs/`:
  "`extensions.md`: how to write an extension".
- §9: "An extension's code runs in a sandboxed frame with no network
  (ADR 0069). Never run it, or put its markup, in the app's own page."
- §14, step 14: "✅ Extensions: checkers, commands, views, packs, styles and
  tools from others, in a closed frame (ADR 0069)."
- docs/backlog.md: a row "Extensions and zettels | extensions.md | K |
  0069–0070".
