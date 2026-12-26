# 0032: The document and the editor as embeddable components

## Context

GSSK Studio, by the same author, writes papers about the models it runs,
and has made this emulator its article engine (the studio's ADR 0035,
sholtomaud/gssk-studio#94). Its Write pane must show a document beside the
model's diagram and results, so writing never leaves the studio (#96 there,
#77 here). The app's `<latex-preview>` and `<latex-editor>` can't be lifted
as they are: they read and write the app's stores (document, references,
images, diagnostics, comments, the assistant, the print requests), so they
only work inside this app.

## Decision

- **Two embeddable elements**, in `src/components/` like any other:
  - `<latex-document>`: the preview in its isolated, printable iframe.
    The host sets `source`, `bibFiles` (`.bib` sources by the name
    `\bibliography` uses) and `images` (blobs by the name
    `\includegraphics` uses), calls `print()`, and hears `latex-rendered`
    with the render's findings and title. The reader can zoom it from its
    own bar (#127); the host may set `zoom` (`'auto'`, `'width'`, `'text'` or a
    scale, 1 being 100%) and hears `latex-zoom` when it changes, so that it
    can remember it. The component stores nothing.
  - `<latex-source-editor>`: Monaco with the LaTeX grammar, its own
    language worker (syntax, lint and spelling markers), `value`,
    `readOnly`, `insert()`, and a `latex-change` event on every edit. A
    host that also shows the document passes its render findings to
    `renderDiagnostics`, so references and citations are marked too.
    No comments, assistant, Zotero, storage or network: those are the app's.
- **One preview, two hosts.** The iframe, its stylesheets, scaling and
  printing move out of `<latex-preview>` into `PreviewFrame`
  (`src/render/preview-frame.ts`), which reads its inputs from a function
  the host gives it. `<latex-preview>` is now that frame fed by the app's
  stores; `<latex-document>` is the same frame fed by properties. There is
  one preview implementation, not two.
- **Built as a library** with `npm run build:embed`: `dist-embed/`, an ES
  module `latex-emulator.js` with its chunks, workers, fonts and
  dictionaries beside it, all resolved against `import.meta.url` so it runs
  from any path. Monaco's CSS is `dist-embed/monaco.css`, which the host
  loads with the module. A host vendors a build of a pinned commit (the
  studio pins it by commit and SHA-256, as it pins its kernel).
- **Proved in a bare host.** `embed.html` (with `embed/host.ts`) hosts
  both elements with no app shell, no stores and no Tailwind, under a
  CSP whose `connect-src` is `'self'` only. `e2e/specs/embed.spec.ts` runs
  it on the dev server and the production build: it loads with no errors
  and links no stylesheet but Monaco's, an edit reaches the host and the
  preview, the host's bibliography and images render, the editor marks
  syntax errors, and `print()` prints only the document under its title.
  The production server serves it with clean URLs off
  (`e2e/support/serve.json`), since `serve -s` would answer the app.

## Consequences

- The studio (and later the licensed SDK, #77) can embed the emulator
  without its app. A host owns storage, so saving is the host's.
- `embed.html` ships in the app's build and its Pages site as a small
  demonstration of the components.
- The library bundles its own copy of the curated Monaco (about 1 MB
  gzipped, loaded when the editor first opens). A host with its own Monaco
  0.57.0 still loads this one; sharing one copy is a later optimisation.
- Library mode inlines assets. The language worker's dictionaries are
  imported with `no-inline`, so they stay files: as `data:` URLs, a host's
  `connect-src 'self'` stopped the worker fetching them and spelling was
  silently off (#115).
- Library mode also inlines the fonts a stylesheet names, which put
  Monaco's codicon font in `monaco.css` as a `data:` URL that a host's
  `font-src 'self'` (or `default-src 'self'`) CSP blocks. The embed build
  writes such fonts back out as files beside the stylesheet
  (`src/embed/data-fonts.ts`), so the components need no CSP relaxation.
- The package itself is tested, not only the source: the `embed` suite
  (`e2e/embed/`) builds `dist-embed/` and runs it in a host page under a
  sub-path with a CSP that allows only its own origin (#116).
- A host may move the components or take them out and put them back. Taken
  out, the editor stops its worker and frees Monaco (undo history goes, the
  text stays); put back or moved, the preview sets its iframe up again,
  since browsers reload a moved iframe (#119).
- Spell checking in the embedded editor is English, as in the app.
