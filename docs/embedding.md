# Embedding the editor and preview

LaTeX Emulator's editor and preview are web components, so another page can
use them without the app. The host page owns the files: it sets the
document, its references and its figures, and hears every edit. The
components store nothing and send nothing anywhere.

`example-host.html` is a working host with a diagram and a chart of its
own ([live](https://sholtomaud.github.io/latex-emulator/example-host.html)).

## Load them

Build them with `npm run build:embed` and serve the whole `dist-embed/`
folder from your own site. Then:

```html
<link rel="stylesheet" href="latex-emulator/monaco.css" />
<script type="module" src="latex-emulator/latex-emulator.js"></script>

<latex-workbench style="height: 100vh"></latex-workbench>
```

- **Same origin.** The components start web workers, which browsers only
  allow from the page's own origin. A build of the latest version is at
  `https://sholtomaud.github.io/latex-emulator/embed/`; only pages on
  `sholtomaud.github.io` can use it in place.
- **Pin a version.** That copy changes with every release. For a fixed
  version, build a commit and keep the result with your code.
- **Types.** `latex-emulator.d.ts` in the build declares everything below.
- **Give it a height.** The elements fill the space you give them.

## The elements

| Element                 | What it is                                             |
| ----------------------- | ------------------------------------------------------ |
| `<latex-workbench>`     | The editor and the preview side by side, already wired |
| `<latex-source-editor>` | The editor alone                                       |
| `<latex-document>`      | The preview alone, which is also what prints           |

With the separate elements, wire them yourself:

```js
editor.addEventListener('latex-change', (e) => (preview.source = e.detail));
preview.addEventListener('latex-rendered', (e) => {
  const { source, renderDiagnostics } = e.detail;
  editor.renderDiagnostics = { source, diagnostics: renderDiagnostics };
});
```

### Properties

| Property   | On                 | Meaning                                           |
| ---------- | ------------------ | ------------------------------------------------- |
| `value`    | workbench, editor  | The LaTeX source                                  |
| `source`   | preview            | The LaTeX source                                  |
| `readOnly` | workbench, editor  | No edits                                          |
| `figures`  | workbench, editor  | Figures to offer the author (see below)           |
| `bibFiles` | workbench, preview | `.bib` sources by name: `{ refs: '@article{…}' }` |
| `images`   | workbench, preview | PNG, JPEG, PDF or SVG `Blob`s by name             |
| `zoom`     | workbench, preview | How big the page is shown (see below)             |

Properties can be set before the script has loaded. To change `bibFiles`
or `images`, set a new object.

### Methods

| Method                 | On                 | Does                                                                  |
| ---------------------- | ------------------ | --------------------------------------------------------------------- |
| `insertFigure(figure)` | workbench, editor  | Puts a figure at the cursor as a standard float; `false` if read-only |
| `insert(text)`         | workbench, editor  | Inserts LaTeX at the cursor                                           |
| `whenLoaded()`         | workbench, editor  | Resolves once the editor is showing                                   |
| `print({ title })`     | workbench, preview | Opens the print dialog, for Save as PDF                               |
| `projectFiles()`       | workbench, preview | The files pdflatex needs, as `Blob`s by name                          |
| `ready()`              | preview            | Resolves once the preview shows the current source                    |

### Events

All of them bubble, so you can listen on `<latex-workbench>`.

| Event               | `detail`                                                                                   |
| ------------------- | ------------------------------------------------------------------------------------------ |
| `latex-change`      | The new source, after every edit                                                           |
| `latex-rendered`    | `source`, `title`, `diagnostics`, `renderDiagnostics`, `figures` used and `missingFigures` |
| `latex-figure-open` | `name` of the figure the author double-clicked                                             |
| `latex-zoom`        | `zoom`, as set, and the `scale` it gives (1 is 100%)                                       |

### Zoom

The author zooms from the bar above the preview. `zoom` is what they chose:
`'auto'` (fits the pane, at most 100%), `'width'` (the page fills the pane),
`'text'` (the text fills it, margins out of view) or a scale from 0.25 to 4.
It never changes the PDF. The components don't remember it, but you can:

```js
paper.zoom = savedZoom ?? 'auto';
paper.addEventListener('latex-zoom', (e) => save(e.detail.zoom));
```

## Supply diagrams and charts

Give each figure a file and an entry in the list:

```js
paper.images = {
  'figures/diagram.svg': new Blob([diagramSvg], { type: 'image/svg+xml' }),
  'figures/run-1-levels.svg': new Blob([chartSvg], { type: 'image/svg+xml' }),
};
paper.figures = [
  { name: 'figures/diagram.svg', title: 'Model diagram' },
  {
    name: 'figures/run-1-levels.svg',
    title: 'Run 1: levels',
    caption: 'Levels over 100 days.',
  },
];
```

- The author sees them on typing `\includegraphics{`, or your own button
  calls `paper.insertFigure(paper.figures[0])`.
- The document gets plain LaTeX: `\includegraphics{figures/run-1-levels}`,
  with no extension, in a `figure` float.
- When a run changes, set `images` again and the paper redraws.
- `latex-rendered` says which figures the paper uses, so you need only
  keep those fresh. Its `missingFigures` are names you haven't supplied.
- On `latex-figure-open`, show the diagram or the run behind the figure.

An SVG must declare `xmlns="http://www.w3.org/2000/svg"` and should have a
`width` and `height`. It is drawn as an image, so it can't load fonts, other
images or scripts.

pdflatex can't read SVG, so `projectFiles()` adds a 300 dpi PNG of each one.
If you can make a PDF of a figure, supply it under the same name
(`figures/diagram.pdf`): the preview draws the SVG and pdflatex takes the PDF.

## Content Security Policy

The strictest policy the components work under:

```
default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:
```
