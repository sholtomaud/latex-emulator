# Writing an extension

An extension adds to the app without being part of it: checkers, commands,
side bar views, submission packs, style profiles, and tools for the
assistant's model. The decisions behind this are in
[ADR 0069](decisions/0069-extensions.md).

## The files

A folder, or a `.zip` of one, with:

- `manifest.json`: what the extension is, adds and asks for;
- `main.js`: its code, one JavaScript module with no imports. Leave it out if
  the extension is only packs and styles.

The author adds the `.zip` in the app, under **Extensions → Add from a
file…**, and sees what it asks for first. To ship an extension with your own
copy of the app, put the folder in [`extensions/`](../extensions/README.md).

## The manifest

```json
{
  "id": "weak-words",
  "name": "Weak words",
  "version": "1.0.0",
  "api": "1.0",
  "publisher": "Your society",
  "description": "Finds words that say little.",
  "permissions": { "document": "propose" },
  "checkers": [{ "id": "weak", "title": "Weak words" }],
  "commands": [{ "id": "cut", "title": "Cut weak words", "panel": "checks" }],
  "views": [{ "id": "count", "title": "Weak words", "element": "weak-words" }],
  "tools": [{ "name": "count", "description": "Count the weak words." }]
}
```

| Field | What it is |
| --- | --- |
| `id` | Lower-case letters, digits and hyphens, 30 at most. A file with the same id replaces the extension. |
| `version` | `major.minor.patch`. |
| `api` | The version of this interface it was written for. |
| `permissions.document` | `none` (the default), `read`, `propose` (tracked changes that wait for the author) or `edit` (changes at once). Each includes the ones before it. |
| `permissions.library` | The same, for the Zotero library through the plugin. |
| `checkers` | `id`, `title`. They need `read`. |
| `commands` | `id`, `title`, `about`. With `"panel": "checks"` the button is also beside the app's checks in the Comments view. |
| `views` | `id`, `title`, `about`, `element` (a custom element's name) and `icon` (SVG path data on a 24 × 24 grid; without one, the title's first letter). |
| `tools` | `name`, `description` and `input`, a JSON Schema with `string`, `integer`, `boolean`, `array` and `object`. |
| `packs` | Submission packs. [`extensions/tmlr`](../extensions/tmlr/manifest.json) is a whole one. |
| `styles` | Style profiles, as **Export** in House style writes them. |

A mistake in the manifest is named when the file is added.

## The code

`main.js` has one global, `latexEmulator`:

```js
latexEmulator.register({
  checkers: {
    // { name, source, prose }: findings, at offsets in `source`.
    weak: ({ prose }) =>
      prose.flatMap((p) =>
        [...p.text.matchAll(/\bvery\b/g)].map((m) => ({
          start: p.start + m.index,
          end: p.start + m.index + m[0].length,
          severity: 'info',
          message: 'Say how much instead.',
        }))
      ),
  },
  commands: {
    // { name, source }, or null: what to say, and edits to that source.
    cut: ({ source }) => ({
      message: 'Suggested cutting them.',
      edits: [...source.matchAll(/\bvery /g)].map((m) => ({
        start: m.index,
        end: m.index + m[0].length,
        text: '',
      })),
    }),
  },
  tools: {
    count: async () => {
      const source = await latexEmulator.call('get_source');
      return { weak: source.split(/\bvery\b/).length - 1 };
    },
  },
});

customElements.define(
  'weak-words',
  class extends HTMLElement {
    connectedCallback() {
      latexEmulator.onDocument((document) => {
        const n = document?.source.split(/\bvery\b/).length - 1;
        this.textContent = document ? `${n} weak words` : 'No document.';
      });
    }
  }
);
```

- **`prose`** is the text a reader reads: a list of `{ start, end, text }`
  without mathematics, commands, keys and comments. `text` is just as it is in
  the source, so `start` plus an offset in it is a place in `source`.
- **A finding** has `start`, `end` and `message`; `severity` (`error`,
  `warning`, `info` or `hint`; `warning` if left out); and maybe a `fix`,
  `{ title, edits: [{ start, end, text }] }`, which the author applies with a
  click.
- **A command** may answer with a string, `{ message, edits }` or nothing. The
  edits become tracked changes with `propose` and are made at once with
  `edit`. They are refused if the text changed meanwhile, or if they cite a
  work that isn't in the references.
- **`latexEmulator.call(name, args)`** runs one of the app's
  [commands](../src/commands/), the ones the assistant and agents use:
  `get_outline`, `get_node`, `check`, `propose_edit`, `search_items`… A refusal
  rejects with an `Error` that has a `code`. The ones that look something up
  online are left out.
- **`latexEmulator.onDocument(listener)`** is for views: it gives
  `{ name, source }` now and after each change, and returns a function that
  stops it.
- **`latexEmulator.api`** is the interface's version.

A view may use the app's colours: `--boba-bg`, `--boba-surface`,
`--boba-border`, `--boba-text`, `--boba-text-muted` and `--boba-accent`.

## Where the code runs

In a sandboxed frame, one for the checkers, commands and tools together and
one for a view while it is open. They share no memory. The code has no
network, no storage, no access to the app's page, no `eval`, and no imports,
workers or scripts of its own in further frames. Pictures work as `data:` and
`blob:` addresses. Bundle whatever else it needs into `main.js`.

A checker has 10 seconds to answer, a command or tool 60. Code that fails to
load, answers late or tries to open another page is stopped, and the author is
told why.

A tool's answer goes to the model the author chose. The tools of an extension
that can read the document are offered only for documents the assistant may
read too.

## Versions

`api` is `1.0`. An addition raises the minor number; the app runs an extension
written for the same major number and the same or a lower minor one. Something
to be removed is marked here for at least one minor version before a major one
drops it. When that happens, the extension stays in the list, stopped, until
its publisher's new version replaces it.
