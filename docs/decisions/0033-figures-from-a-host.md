# 0033: Diagrams and charts from a host page

## Context

ADR 0032 made the preview and the editor embeddable. GSSK Studio, their
first host, writes papers about its models, and its figures (the model's
diagram, a chart of each run) are SVG. The preview treated an SVG as a
missing image, the author had to know the files' names, and nothing gave
the host a folder that compiles, since pdflatex can't read SVG. The studio
has decided that its documents stay standard LaTeX, with no new commands,
and that what a figure is bound to lives in the studio (its ADR 0035).

## Decision

- **An SVG answers to the name pdflatex will look for.**
  `\includegraphics{figures/levels}` draws `figures/levels.svg` when there is
  no PDF, PNG or JPEG of that name. An SVG beside a PDF is drawn in its
  place, at the PDF's size, since browsers can't draw a PDF (ADR 0013).
  Writing `{levels.svg}` works in the preview and warns
  (`render/svg-image`), with a fix that drops the extension.
- **Its size** is its `width` and `height`, else its `viewBox`, at CSS's
  96 px to the inch.
- **SVG is only for hosts.** The app's own Images still refuse it (ADR
  0013): the app has no project export that would convert one.
- **It is drawn only through `<img>` with a `blob:` URL.** Browsers run no
  script in such an image and load nothing it links to. Its markup never
  enters the document, so `to-dom.ts` and the CSP are unchanged.
- **Figures are a list the host gives** (`figures`): offered while typing
  `\includegraphics{`, and written by `insertFigure()` as a plain `figure`
  float. The binding goes the other way through events:
  `latex-rendered` lists the figures used and the names nothing was found
  for, and `latex-figure-open` says which figure was double-clicked.
- **`projectFiles()`** gives the project folder's files (ADR 0015) with a
  300 dpi PNG of each SVG that has no PDF. The PNG records its resolution,
  so pdflatex sets it at the same size.
- **`<latex-workbench>`** is the editor and the preview wired together. The
  two separate elements stay, for a host with its own layout.
- **One public interface**, `src/embed/api.ts`. The components implement
  it, and the build ships that file as `latex-emulator.d.ts`. It has its own
  version, `API_VERSION`.
- **Published on Pages** under `embed/`, outside the app's precache. A host
  that needs a fixed version copies a build of a pinned commit, as the
  studio does.

## Consequences

- The PDF from the browser keeps the figures as vectors; the PDF from
  pdflatex has them at 300 dpi. A host that can write a PDF of a figure
  should supply it beside the SVG.
- Text in an SVG uses the reader's fonts, since an `<img>` can't load any.
- A page on another origin can't use the published copy directly: browsers
  refuse to start a worker from another origin. It must serve its own copy.
