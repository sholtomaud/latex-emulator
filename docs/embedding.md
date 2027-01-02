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
| `getDiagnostics()`     | workbench, editor  | Everything found in the source, once it is all in                     |
| `getSuggestions()`     | workbench, editor  | The proposed edits still waiting (see below)                          |
| `getSource()`          | workbench          | The same as `value`, with `setSource(text)`                           |

### Events

All of them bubble, so you can listen on `<latex-workbench>`.

| Event               | `detail`                                                                                   |
| ------------------- | ------------------------------------------------------------------------------------------ |
| `latex-change`      | The new source, after every edit                                                           |
| `latex-rendered`    | `source`, `title`, `diagnostics`, `renderDiagnostics`, `figures` used and `missingFigures` |
| `latex-figure-open` | `name` of the figure the author double-clicked                                             |
| `latex-zoom`        | `zoom`, as set, and the `scale` it gives (1 is 100%)                                       |
| `latex-diagnostics` | `source` and all its `diagnostics`: syntax, advice, spelling, references                   |
| `latex-suggestions` | The `suggestions` waiting, when one is made, changed, accepted or rejected                 |
| `latex-reference`   | `key`, `file` and the new `bibFiles`, after `addReference`: save them                      |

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

## Work on the document from your page

`<latex-workbench>` has the commands the app's assistant and agents use, as
methods. Each returns a Promise and takes one object. The types say what each
argument means.

| Method                                        | Does                                                                    |
| --------------------------------------------- | ----------------------------------------------------------------------- |
| `getOutline()`                                | The sections, equations, figures and paragraphs, each with an `id`      |
| `getNode({ id })`                             | One part: its LaTeX, its `rev`, what it cites and refers to             |
| `check()`                                     | What is wrong now, with codes and places                                |
| `applyEdit({ quote, replacement, intent })`   | Makes an edit, one undo step                                            |
| `proposeEdit({ quote, replacement, intent })` | Makes an edit that is marked in the editor until you settle it          |
| `addReference({ bibtex })`                    | Adds an entry to the document's `.bib` file and fires `latex-reference` |

```js
const { nodes } = await paper.getOutline();
const { text, rev } = await paper.getNode({ id: 'label:sec:methods' });

const { check } = await paper.applyEdit({
  quote: 'We seen',
  replacement: 'We saw',
  intent: 'Grammar',
});
if (check.undefined_references.length) warn(check.undefined_references);
```

- An edit quotes the text it changes, with `line` if the same text occurs
  more than once. To replace a whole part, give its `id` and the `rev` you
  read: the edit is refused if the author has changed it since.
- An edit can only cite works in `bibFiles` or in the document's own
  `thebibliography`.
- A method that can't do it rejects with an `Error` whose `code` is stable:
  `not-found`, `stale`, `refused`, `unavailable` (read-only, or not in the
  page) and `invalid-arguments`.

### Suggestions

The components mark a proposed edit but have no buttons for it, since the
decision belongs in your page:

```js
paper.addEventListener('latex-suggestions', (e) => {
  for (const s of e.detail.suggestions) show(s.old, s.text, s.intent, s.id);
});
acceptButton.onclick = () => paper.acceptSuggestion(id); // keep the new text
rejectButton.onclick = () => paper.rejectSuggestion(id); // put back the old
```

The new text is in `value` from the start. Suggestions aren't kept when the
page closes, so settle them before saving, or save `old` with the document.

## In an iframe

To keep the editor out of your page, or to use it from another site, put a
page like this on the site that serves the package:

```html
<link rel="stylesheet" href="latex-emulator/monaco.css" />
<latex-workbench style="height: 100vh"></latex-workbench>
<script type="module">
  import { serveFrame } from './latex-emulator/latex-emulator.js';
  serveFrame(document.querySelector('latex-workbench'), {
    hosts: ['https://journal.example'],
  });
</script>
```

In your own page, `latex-emulator-client.js` gives you the same methods and
events. Serve it with your page, along with the one file it imports (about
2 KB together):

```js
import { connectFrame } from './latex-emulator-client.js';

const paper = await connectFrame(iframe, 'https://latex.example');
await paper.set({ value: source, bibFiles, images, readOnly: false });
paper.addEventListener('latex-change', (e) => save(e.detail));
await paper.applyEdit({ quote, replacement, intent });
```

- **Only the origins in `hosts` can drive it**, and only from the page
  around the iframe. Everyone else is refused.
- Every method returns a Promise. Set properties with `set()`.
- If the iframe loads again, it fires `latex-reloaded`: set the properties
  again.
- If you sandbox the iframe, it needs `allow-scripts`, `allow-same-origin`
  and, for `print()`, `allow-modals`.

### The messages

`connectFrame` is a thin layer over `postMessage`. Without it:

1. Post `{ latexEmulator: 'hello' }` to the iframe. It answers, and also
   says on loading, `{ latexEmulator: 'frame', version, instance }`, or
   `{ latexEmulator: 'refused' }`. Check the message's `origin`.
2. Post `{ latexEmulator: 'connect' }` to the iframe's origin with a
   `MessagePort`. Everything else goes over that port. The first message is
   `{ ready: true, version }`.
3. Send `{ id, method, args }`, with your own number for `id` and `args` an
   array. The answer is `{ id, ok: true, value }` or
   `{ id, ok: false, code, message }`. Events arrive as `{ event, detail }`.

## The whole app, with your page keeping the paper

`npm run build:hosted` makes `dist-hosted/`: all of LaTeX Emulator, to show in
an iframe of your own site. Your page keeps the paper, and the app keeps no
copy. Serve the folder with your app, from any path:

```html
<iframe id="paper" src="latex-emulator/index.html?hosted=my-app"></iframe>
```

`my-app` names what it keeps in the author's browser: preferences such as pane
sizes, and [what is the author's own](#what-stays-in-the-browser). Then drive it with the client in the same folder:

```js
import { connectApp } from './latex-emulator/latex-emulator-client.js';

const app = await connectApp(iframe, location.origin);
await app.open(paper);
app.addEventListener('latex-change', (e) => (paper.source = e.detail));
app.addEventListener('latex-paper', (e) => Object.assign(paper, e.detail));
app.addEventListener('latex-reloaded', () => app.open(paper));
```

- **A paper** is `{ id, name, source, bibFiles, workspace, images }`. Give each
  paper an `id` of its own, and a copy of one a new `id`: the author's chats and
  permissions are kept by it, so two papers with one `id` would share them. Start
  with `workspace: null` and `images: {}`. Keep `workspace` as it is: it holds
  the comments, versions and tracked changes. `images` are the files the
  author added, as Blobs by their SHA-256.
- **`latex-change`** comes with every edit to the text. **`latex-paper`** comes
  soon after a change to anything else. Before you save or close, `flush()`
  gives the whole paper as it is now.
- **`setFigures({ figures, images })`** supplies your diagrams and charts, as
  [above](#supply-diagrams-and-charts), and `latex-figure-open` says that the
  author wants to edit one.
- **`setTheme({ scheme, colors, fontFamily })`** makes the app look like yours:
  see [below](#your-colours).
- **`setSource()`** replaces the text, and comments follow it. **`insert()`**
  adds text at the cursor.
- It works only from your own origin.
- API keys last until the page closes.

### Your colours

```js
await app.setTheme({
  scheme: 'dark',
  colors: {
    background: '#1a1a19',
    surface: '#222221',
    border: '#33332f',
    text: '#f0efec',
    mutedText: '#94938a',
    accent: '#3987e5',
  },
  fontFamily: 'system-ui, sans-serif',
});
```

`scheme` is `light` or `dark`, whatever the author's system says. `background`
is behind the LaTeX, `surface` is the toolbars and side panels, and `accent` is
the main button, what is switched on and the keyboard's focus. They take any
CSS colour, and you can leave any out. Call it before `open`, and again when your
own theme changes. The app starts in the last one it was given. The paper stays
white, as it prints.

The author can open the page in a window of its own, for a second screen. If your
iframe has a `sandbox` attribute, it needs `allow-popups` and `allow-modals` for
that and for printing.

### What stays in the browser

The author's chats with the assistant and what they told it to remember, their
style profiles and extensions, and what they let agents do. These are in
IndexedDB databases on your origin whose names start with `my-app:`. They are
there the next time, in the same browser. They are never in the paper you get,
so you can pass it on. Chats may quote the paper. When an author deletes one of
your papers, its chats stay until they clear them or their browser's site data.

What the app can send, and when, is in [outbound/](outbound/README.md).

## Versions

`API_VERSION` is the version of everything on this page, by semantic
versioning. A minor version only adds. What a later version will remove is
first marked `@deprecated` in the types, with what to use instead, for at
least one minor version, and goes only in a new major version. An iframe and
its client must have the same major version, or `connectFrame` rejects.

## Content Security Policy

The strictest policy the components work under:

```
default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:
```
