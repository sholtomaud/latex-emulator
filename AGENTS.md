# AGENTS.md — LaTeX Emulator

Instructions for AI coding agents (and humans) working in this repository.
This file is the **single source of truth** for project conventions.
`CLAUDE.md` imports it and adds only Claude-Code-specific notes.

---

## 1. What we are building

A **Progressive Web App** that lets a user write LaTeX in a **Monaco editor** and get:

1. **Live diagnostics.** Syntax errors (unbalanced braces, unclosed environments,
   `\begin`/`\end` mismatch), lint warnings (chktex-style style rules), unknown
   or unsupported commands, and **spell checking** of prose (never of command
   names, labels, keys or math).
2. **Editor intelligence.** Syntax highlighting, completion for commands,
   environments, `\ref`/`\cite` keys, hover docs, folding by section and
   environment, and quick-fixes for common diagnostics.
3. **Live preview.** A paginated preview that looks like a LaTeX-typeset document.
4. **A PDF download that matches the preview.** It is produced by the browser's
   own print engine (`window.print()` → "Save as PDF"), driven by
   **paged-media CSS**. No PDF.js, no jsPDF, no server, and no canvas
   rasterisation. The PDF text must stay real, selectable, searchable text.

### Explicit non-goals

- **We do not compile TeX.** We do not port or WASM-build TeX, pdfTeX, XeTeX,
  LuaTeX or any TeX distribution. We do not ship `.sty`/`.cls` files.
- We **emulate** a well-defined subset of LaTeX (see §6). We parse it into an
  AST and render it to semantic HTML, MathML and CSS.
- No backend. Everything runs client-side and works offline once installed.

---

## 2. Technology constraints (hard rules)

| Area                | Rule                                                                                                                                                                                                                                                     |
| ------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| App framework       | **Boba** (`github:sholtomaud/boba`): light-DOM Custom Elements, `BaseComponent`, the Boba `Router`, the `EventTarget` `Store`. No React, Lit, Vue, Svelte, etc.                                                                                          |
| Languages           | **TypeScript** (Node ≥ 25 native type stripping) and, where justified, **Rust compiled to WASM**. Nothing else.                                                                                                                                          |
| Shared types        | Rust types that cross the WASM boundary generate their TS definitions with the **`ts-rs`** crate. Never hand-write a TS mirror of a Rust struct.                                                                                                         |
| Runtime deps        | **`monaco-editor` is the only runtime npm dependency.** Everything else uses native browser APIs.                                                                                                                                                        |
| Browser APIs        | Custom Elements, ES modules, Web Workers, MathML Core, CSS Paged Media (`@page`), CSS `hyphens`, `text-wrap`, `@font-face`, Service Worker, Cache API, OPFS/IndexedDB, File System Access (progressive enhancement), `Intl.Segmenter`, `window.print()`. |
| Dev tooling         | Inherit Boba's template: Vite (dev server and bundling only), `node --test`, Playwright, oxlint, Prettier, `tsc` for typechecking. Rust: `cargo`, `wasm-bindgen`/`wasm-pack`, `clippy`, `rustfmt`.                                                       |
| Adding a dependency | Not allowed without an explicit justification in the PR description: why a native API or ~200 lines of our own code won't do. Dev-only deps get the same scrutiny.                                                                                       |

### Where Rust/WASM is allowed

**Default to TypeScript.** Move a module to Rust only when one of these holds,
and record the decision in `docs/decisions/`:

- Profiling shows the TS version blocks typing latency (target: diagnostics
  in < 50 ms for a 2,000-line document, measured in a worker).
- It is a self-contained, CPU-heavy algorithm with a narrow interface. Likely
  candidates are the Hunspell-compatible spell checker, Knuth–Plass line
  breaking, and the incremental parser if the TS one proves too slow.

A given capability is implemented in **one** language. Never keep parallel TS
and Rust implementations of the same thing, except for a short-lived fallback
during a migration, behind a flag and removed in the same milestone.

WASM is loaded with `WebAssembly.instantiateStreaming` (via `wasm-bindgen
--target web` output) **inside a Web Worker**, never on the main thread.

---

## 3. Boba conventions (inherited — follow exactly)

- **Components:** one folder per component in `src/components/<tag-name>/`
  with exactly three files: `<tag-name>.html`, `<tag-name>.css`, `<tag-name>.ts`.
  Import markup and styles with Vite's `?raw`. Extend `BaseComponent`. Guard
  `customElements.define` with `customElements.get`.
- **Light DOM only.** Do not call `attachShadow`. `:host` in component CSS is
  rewritten to the tag name by `BaseComponent`. Monaco also relies on being
  in the light DOM.
- **Dynamic markup:** put a `<template>` in the `.html` and clone and populate
  it with DOM APIs (`cloneNode`, `textContent`, `classList`). Do not build
  HTML strings in TS (see §9, Security).
- **Imports:** always use explicit `.ts` extensions on relative imports.
- **TypeScript must be erasable** (`erasableSyntaxOnly`, so Node can strip
  types). That means **no `enum`, no `namespace`, no constructor parameter
  properties, no `import x = require()`**. Use `as const` objects plus union
  types instead of enums.
- `verbatimModuleSyntax` is on: use `import type` for type-only imports.
- `strict` is on. Avoid `any`; use `unknown` and narrow it.
- Custom element tag names are kebab-case and contain a hyphen.
- Routing goes through the Boba `Router` (`src/core/router/router.ts`), with
  routes registered in `src/main.ts`. Respect `window.BOBA_BASE_URL` so the app
  works under a GitHub Pages sub-path.
- App state lives in `Store` instances in `src/store/`. Components subscribe
  to `change` events; they do not reach into each other.
- Treat `src/core/` as vendored Boba code. Fix bugs upstream in `sholtomaud/boba`
  where practical, and note any local divergence in `docs/decisions/`.

---

## 4. Architecture

```
          ┌──────────────── main thread ─────────────────┐
 keystroke│ <latex-editor> (Monaco)                      │
  ───────►│   model.onDidChangeContent ──debounce──┐     │
          │                                        ▼     │
          │                  postMessage(text, version)  │
          └────────────────────────────────────────┬─────┘
                                                   ▼
          ┌──────────── language worker ─────────────────┐
          │ lexer → parser → AST (+ source ranges)       │
          │   ├─ diagnostics: syntax · lint · spelling   │
          │   ├─ symbols: labels, cites, sections, macros│
          │   └─ (optional) WASM: spell / parse          │
          └───────┬───────────────────────┬──────────────┘
                  │ markers, symbols       │ AST
                  ▼                        ▼
   monaco.editor.setModelMarkers   renderer (main thread)
   completion/hover providers      AST → DOM (HTML + MathML)
                                     │  two-pass: counters, refs, TOC
                                     ▼
                         <latex-preview> same-origin <iframe>
                           document.css + paged-media CSS
                                     │
                                     ▼
                     iframe.contentWindow.print() → PDF
```

Key design decisions:

1. **One AST, many consumers.** The parser produces a lossless AST in which
   every node carries a `{ start, end }` source range (UTF-16 offsets, to
   match Monaco). Diagnostics, highlighting support, outline, completion and
   rendering all consume that AST. Nobody re-parses with regexes.
2. **Error-tolerant parsing.** The parser must always return an AST, even for
   broken input, with error nodes and diagnostics. Typing an unclosed `{`
   must not blank the preview.
3. **Off-main-thread language work.** Lexing, parsing, linting and spell
   checking run in a module Web Worker (`new Worker(new URL(..., import.meta.url),
{ type: 'module' })`). Messages are versioned: drop any result whose
   `version` is older than the model's current version.
4. **Preview is the print target.** The preview is a same-origin `<iframe>`
   containing _only_ the rendered document and its stylesheets, with no app
   chrome and no Tailwind. "Download PDF" calls `print()` on that iframe, so
   the preview and the PDF use the same CSS. Before printing, set the iframe
   document's `<title>` to the intended filename, because Chromium uses it as
   the default PDF name. The iframe gets its document from `srcdoc` with a
   doctype, so it is in **standards mode** (a bare `about:blank` iframe is in
   quirks mode, which drops the line-height strut around inline math); an
   e2e test checks `document.compatMode`.
5. **Two-pass rendering.** Like LaTeX's `.aux` file: pass 1 collects labels,
   counters, section titles and citations; pass 2 renders with resolved
   `\ref`, `\pageref` (see §7), `\tableofcontents` and the bibliography.
   Unresolved references render as **`??`** and raise a warning, just like LaTeX.
6. **Math via native MathML Core.** TeX math is converted to MathML by our own
   translator; MathJax and KaTeX are not allowed. It is rendered with a
   self-hosted OpenType math font.

---

## 5. Target repository layout

The repo was scaffolded from Boba's `template/` (milestone 1); the demo pages
were removed. Grow toward:

```
src/
├── main.ts                       # routes, boot, SW registration
├── pwa/                          # service worker registration + precache list (ADR 0021)
├── core/                         # Boba core (base-component, router, store)
├── store/                        # app stores: document, diagnostics, workspace, ui, print,
│                                 #   bib, images
├── storage/                      # DocumentRepository (documents + versions):
│                                 #   IndexedDB + in-memory; pure storage-status
│                                 #   logic (ADR 0019); the vault: remembered secrets
│                                 #   in the password manager, else encrypted (ADR 0024)
├── images/                       # pure: image headers (pdfTeX natural size),
│                                 #   graphicx name resolution (ADR 0013)
├── references/                   # pure: DOI/URL input, CSL-JSON → BibTeX, citation
│                                 #   keys, .bib cleaning (ADR 0008), per-document
│                                 #   .bib subsets and merging (ADR 0020)
├── assistant/                    # the writing assistant (ADR 0023): providers,
│                                 #   streaming, keys, pane sizing, the tool loop
│                                 #   (pure, tested), and its browser wiring;
│                                 #   edits.ts: proposed edits (ADR 0034);
│                                 #   review/: the reviewing agent (ADR 0025) and the
│                                 #   citation checker (ADR 0039);
│                                 #   inline/: suggestions while typing (ADR 0036)
├── embed/                        # the embeddable components' entry (npm run build:embed
│                                 #   → dist-embed/) and their pure helpers (ADR 0032);
│                                 #   api.ts: the public interface, shipped as its .d.ts;
│                                 #   figures a host supplies, project files (ADR 0033)
├── convert/                      # pure: pasted HTML (Word, Google Docs, web) and
│                                 #   Markdown → LaTeX (ADR 0030)
├── docx/                         # the Word download (ADR 0038): the render tree →
│                                 #   WordprocessingML, MathML → OMML (pure, tested),
│                                 #   and its browser wiring
├── share/                        # share for feedback (ADR 0031): the document and
│                                 #   comments in a link's #fragment, quotes found in
│                                 #   the source (pure, tested), and its browser wiring
├── comments/                     # comment threads (ADR 0025): anchors that follow
│                                 #   edits, threads, the controller (pure, tested)
├── changes/                      # track changes (ADR 0035): the change model, word
│                                 #   diff, margin stacking, the controller (pure,
│                                 #   tested), and its browser wiring
├── ai-use/                       # the AI-use record (ADR 0040): blocks the assistant
│                                 #   wrote and what is left of them, the disclosure
│                                 #   statement and report (pure, tested), and wiring
├── workspace/                    # documents: pure Workspace logic, names, and the
│                                 #   browser wiring (autosave, import/export)
├── submission/                   # the arXiv package and its pre-flight report
│                                 #   (pure, tested), and its browser wiring (ADR 0037)
├── components/
│   ├── app-shell/                # layout: editor | preview split, toolbar
│   ├── download-menu/            # the toolbar's one Download button + menu (ADR 0022)
│   ├── arxiv-dialog/             # the arXiv pre-flight report (ADR 0037)
│   ├── latex-editor/             # Monaco host element
│   ├── latex-preview/            # the app's preview: PreviewFrame fed by the stores
│   ├── latex-document/           # embeddable preview + print, files set by the host (ADR 0032)
│   ├── preview-zoom/             # the zoom bar above the document, in both of them (#127)
│   ├── latex-source-editor/      # embeddable Monaco editor with its own language worker
│   ├── latex-workbench/          # the two above, wired together (ADR 0033)
│   ├── activity-bar/             # icons choosing the side bar's view (ADR 0022)
│   ├── assistant-panel/          # the secondary side bar (Ctrl/⌘+Alt+B): the
│   │                             #   assistant's chat, pinned or floating (ADR 0023)
│   ├── assistant-setup/          # providers, keys and models (a side bar view)
│   ├── comments-panel/           # the Comments view: threads, reply, resolve,
│   │                             #   Share for feedback (ADR 0031)
│   ├── review-margin/            # comments and changes beside the editor (ADR 0035)
│   ├── change-card/              # one tracked change: Accept, Reject
│   ├── ai-use-panel/             # AI use, in the Versions view (ADR 0040)
│   ├── review-page/              # /review: a shared document, read and commented on
│   ├── document-explorer/        # the primary side bar (Ctrl/⌘+B): Explorer,
│   │                             #   Versions, References, Storage, Comments
│   │                             #   and Assistant setup views
│   ├── image-panel/              # the open document's images (in the explorer)
│   ├── storage-panel/            # storage status, backup/restore (ADR 0019),
│   │                             #   the document's folder (ADR 0015 B)
│   ├── zotero-plugin-panel/      # References: get the Zotero plugin, connect (ADR 0024)
│   ├── diagnostics-panel/        # problems list
│   └── outline-panel/            # section tree
├── latex/                        # PURE TS — no DOM access, runs in Node tests
│   ├── lexer/                    # catcode-aware tokenizer
│   ├── parser/                   # error-tolerant parser → AST
│   ├── ast/                      # node types, visitors, source ranges
│   ├── macros/                   # \newcommand / \renewcommand expansion
│   ├── classes/                  # class geometry from article.cls / size1x.clo;
│   │                             #   elsarticle.cls options + front matter (ADR 0018)
│   ├── document/                 # preamble/body split, class options, metadata
│   ├── commands/                 # registry: supported commands & environments,
│   │                             #   arity, docs, render hooks (single table)
│   ├── algorithmic/              # algpseudocode: body → numbered, nested lines
│   ├── lint/                     # rule-per-file lint rules
│   ├── spell/                    # prose extraction + checker interface
│   └── math/                     # TeX math → MathML
├── render/                       # AST → HNode tree (pure) → DOM (to-dom.ts only);
│                                 #   preview-frame.ts: the printable iframe, for both hosts;
│                                 #   document-css.ts generates @font-face, @page and
│                                 #   geometry custom properties
├── assets/fonts/                 # Latin Modern WOFF2 (Vite-fingerprinted) + GUST licence
├── assets/dict/                  # Hunspell en_US/en_GB .aff/.dic (SCOWL; licences alongside)
├── language/                     # Monaco glue. monaco.ts (curated Monaco entry, the
│                                 #   only runtime import of monaco-editor), Monarch
│                                 #   grammar, and pure positions/markers mapping
├── workers/
│   └── language.worker.ts        # hosts src/latex/* (+ WASM) off main thread
├── styles/
│   ├── app.css                   # app chrome (Tailwind allowed here only)
│   └── document/                 # LaTeX look: NEVER loaded into app chrome
│       └── base.css              # all document rules, driven by generated
│                                 #   custom properties (math.css arrives with math)
└── wasm/                         # generated wasm-bindgen output (gitignored)
zotero-plugin/                    # our Zotero plugin: MCP on Zotero's port (ADR 0024)
├── plugin.json                   # id, version, site, Zotero version range
├── src/                          # pure core (unit-tested): server, tools, config,
│   │                             #   protocol.ts (shared with src/references/)
│   └── zotero/                   # runs only inside Zotero: endpoint, ZoteroPort,
│                                 #   dialog, settings pane
└── integration/                  # npm run test:zotero: the .xpi in a real Zotero
crates/                           # Rust workspace (only if/when needed)
└── latex-spell/ …                # each crate: lib.rs, wasm.rs, ts-rs exports
public/
├── manifest.webmanifest          # + icon-192/512 and maskable PNGs (scripts/make-icons.ts)
└── sw.js                         # hand-written service worker (ADR 0021)
fixtures/                         # *.tex inputs + pdflatex references (see §10)
docs/decisions/                   # short ADRs: NNNN-title.md
docs/backlog/                     # open work, one file per area (§13)
docs/outbound/                    # what the app sends and to whom, one file per feature (§9)
embed.html, embed/host.ts         # a bare host page for the embeddable components (ADR 0032)
example-host.html, embed/example.ts # an example host with its own diagram and chart (ADR 0033)
e2e/
├── specs/                        # functional e2e (dev + prod builds)
├── smoke/                        # fast smoke checks (prod build)
├── embed/                        # the embed package (dist-embed/) in a strict host page
├── visual/                       # toHaveScreenshot specs + __screenshots__/ baselines
└── pages/                        # GitHub Pages build + live-site checks
scripts/playwright-docker.sh      # run Playwright in the pinned CI image
scripts/build-pages.sh            # GitHub Pages build (.pages/<repo>/)
scripts/build-zotero-plugin.ts    # the .xpi + updates.json into <out>/zotero/
scripts/make-reference.sh         # regenerate a fixture's pdflatex references
playwright.config.ts              # projects: functional-dev/-prod, smoke, visual, pages
```

**Boundary rule:** `src/latex/**` must not reference `window`, `document`,
`HTMLElement` or Monaco. It must run unchanged under `node --test` and inside
the worker. `src/render/**` may use the DOM. `src/language/**` is the only place
that imports `monaco-editor`.

---

## 6. Supported LaTeX subset

Grow the subset deliberately. Every supported command or environment lives in
**one registry** (`src/latex/commands/`) with its arity, optional args,
mode (text/math/both), hover documentation and render hook. Completion, hover,
lint ("unknown command") and rendering all read the same registry.

**Tier 1 (MVP)**: implemented except where noted. Math is MathML (ADR 0010).
`\pageref` and the page numbers in `\tableofcontents` print `??` (page numbers
are only known in the printed PDF). Footnotes are collected at the end of the
document (ADR 0003).

- Preamble: `\documentclass[opts]{article}` (`10pt|11pt|12pt`, `a4paper|letterpaper`,
  `twocolumn` later) or `{elsarticle}` (ADR 0018: `preprint`, the front
  matter with labelled authors and addresses, `\ead`, `\cortext`/`\corref`,
  `\fntext`/`\fnref`, `\tnotetext`, abstract and `keyword`/`\sep`,
  `\journal`, its headings and first-page footer, natbib loaded, the
  elsarticle `.bst` styles), `\usepackage` (recognised and validated; known packages
  toggle features, unknown ones warn), `\title`, `\author`, `\date`, `\maketitle`.
- Sectioning: `\section`, `\subsection`, `\subsubsection`, `\paragraph`, starred variants.
- Text: paragraphs (blank line), `\\`, `\newline`, `\par`, `~`, `--`, `---`,
  ` `` ''` quotes, `\emph`, `\textbf`, `\textit`, `\texttt`, `\textsc`, `\underline`,
  size commands, `\footnote`, accents and special-character escapes, `%` comments.
- Lists: `itemize`, `enumerate` (nesting, LaTeX label styles), `description`.
- Math (ADR 0010): `$…$`, `\(…\)`, `\[…\]`, `$$…$$`, `equation(*)`,
  `align(*)`, `gather(*)`, `multline(*)`, `aligned`, `cases`, matrices and
  `array`; Greek, operators, relations, arrows, `\frac`/`\dfrac`/`\binom`,
  `\sqrt[n]`, scripts and primes, big operators with limits, functions,
  `\left…\middle…\right`, `\big…`, `\text`, `\mathbb`/`\mathcal`/`\mathbf`…,
  accents, `\overbrace`, spacing; `\label`, `\nonumber`, `\tag`. Symbols live
  in `src/latex/math/symbols.ts`, the math part of the registry.
- Cross-refs: `\label`, `\ref`, `\eqref`; `\tableofcontents`.
- Misc: `\newpage`, `\clearpage`, `center`, `quote`, `verbatim`, `\verb`.
- Citations (ADR 0007): natbib's `\cite`, `\citet`, `\citep`, `\citealt`,
  `\citealp`, `\citeauthor`, `\citefullauthor`, `\citeyear`,
  `\citeyearpar`, `\citenum`, starred and capitalised forms, `[pre][post]`
  notes and the punctuation options; classic numbered `\cite`; `\nocite`;
  `\bibliographystyle` + `\bibliography{a,b}` run through the BibTeX
  emulator with shipped `.bst` styles (`src/assets/bst/`); hand-written
  `thebibliography`/`\bibitem`.
- Tables (ADR 0012): `tabular` (`l c r p{}`, `|`, `@{}`, `*{n}{}`,
  `\hline`, `\cline`, `\multicolumn`), `booktabs` rules and `\cmidrule`,
  and the `table` float with `\caption`, `\label` and `\ref`. Floats are
  set where they are written (as `[h]`).
- Figures (ADR 0013): the `figure` float and graphicx's `\includegraphics`
  (PNG and JPEG drawn at pdfTeX's natural size, PDF figures as a framed box;
  `width`, `height`, `scale`, `keepaspectratio`, `angle` in quarter turns,
  `draft`) and `\graphicspath`, from the document's own Images folder. An
  embedding host may also supply SVGs, for the preview only (ADR 0033).
- Code (ADR 0014): `listings`' `lstlisting`, `\lstinline`, `\lstset`,
  `\lstdefinestyle`/`style=`; 18 languages generated from TeX Live's
  definitions; fixed and flexible columns, numbers, frames, captions.
- Pseudocode (ADR 0016): algpseudocode's `algorithmic` (`\State`,
  `\Statex`, `\Require`/`\Ensure`, `\If`/`\ElsIf`/`\Else`, `\For`,
  `\ForAll`, `\While`, `\Repeat`/`\Until`, `\Loop`, `\Procedure`,
  `\Function`, `\Call`, `\Return`, `\Comment`; `[n]` line numbers, the
  `noend` option) in algorithm.sty's `ruled` `algorithm` float. float.sty's
  `[H]` is honoured for every float (ADR 0012 places the others as `[h]`).

**Tier 2:** `\newcommand`/`\renewcommand` (with optional-arg defaults),
`abstract`,
`\hyperref`/`\href`/`\url`, `twocolumn`, `geometry` package options.

**Tier 3 (stretch):** `theorem`-style environments,
multi-file projects (`\input`/`\include`; an imported project's are
merged into one document for now, ADR 0028), Knuth–Plass justification, other
document classes (`report`, `letter`).

Anything outside the subset: parse it generically (command + brace groups),
raise a **warning** diagnostic ("`\foo` is not supported by the emulator"),
and render its arguments' text so content is never silently lost.

---

## 7. Making the PDF look like LaTeX

"Perfect PDF" means: **a reader should not be able to tell at a glance that
it didn't come from `pdflatex`.** Measure that with fixtures (§10), not by eye.

**Fonts.** Self-host **Latin Modern Roman/Sans/Mono** (WOFF2, subset to Latin
and punctuation from TeX Live's OpenType files) in `src/assets/fonts/`, with
the GUST Font License, and **Latin Modern Math** for MathML when math lands.
Use optical sizes the way LaTeX does: LM Roman 10 for text (12 for 12pt
documents), 12 for headings, 17 for the title. Every `@font-face` pins
`ascent-override: 80.6%; descent-override: 19.4%; line-gap-override: 0%`
(LM's own typo metrics), so baselines land in the same place on every
platform. Never fall back silently to system fonts. Await
`document.fonts.ready` inside the iframe before printing. A tie (`~`,
U+00A0) is TeX's interword space, not LM's 0.5em no-break space: our own
`tie-<width>.ttf` fonts are declared with `unicode-range: U+00A0` after
each face (ADR 0012).

**Geometry.** Derive sizes from the LaTeX `article` class and its `size1x.clo`
files, exposed as CSS custom properties set from `\documentclass` options.
`src/latex/classes/article.ts` reproduces the class's own arithmetic
(`\textwidth`, `\textheight`, `\oddsidemargin`, `\topmargin` with
`\@settopoint`, size tables, `\@listi`). Lengths are TeX points, and
`toBp` converts them to CSS points (TeX pt = 1/72.27 in, CSS pt = 1/72 in).
**Before adding any value, verify it against `article.cls`/`size1x.clo` and
a `pdflatex` reference.** Cite the source macro in a comment.

**Vertical spacing model** (`styles/document/base.css`, top comment). Every
text block gets `margin-top: skip + b` and `margin-bottom: −b`, where `b` is
the part of its line box below the baseline. With CSS margin collapsing, the
distance between consecutive baselines becomes the next block's
`\baselineskip` plus the skip, which is TeX's rule. `--before`/`--prev-after`
take the maximum, like `\addvspace`. Containers are `flow-root`.

**Paragraph and typography rules (CSS):**

- `text-align: justify; hyphens: auto;` with the document's `lang` set on the
  root, so the browser's hyphenation dictionary for that language is used.
- First paragraph after a heading has no indent; later paragraphs indent by
  `\parindent` with zero `\parskip`, like LaTeX's default.
- **Not** `text-wrap: pretty`: it avoids one-word last lines, which TeX
  happily produces, and so moves breaks away from pdflatex's (found by the
  line-break fidelity test).
- Justified paragraphs use `word-spacing: −0.0555em`, half of Computer
  Modern's interword shrink, because CSS can stretch spaces but never shrink
  them. In the CI browser any value from −0.03em to −0.08em reproduces the
  fixture's breaks. Real Knuth–Plass is a Tier-3 Rust candidate.
- `font-variant-ligatures: common-ligatures`, `font-kerning: normal`,
  old-style figures off, as in LaTeX's defaults.

**Paged media** (`@page` generated by `document-css.ts`, other rules in
`base.css`):

- `@page { size: A4 | letter; margin: … }` computed from the class geometry.
- Page numbers in `@page { @bottom-center { content: counter(page); } }` margin boxes.
- `break-before/after/inside` on headings, figures, equations, list items;
  `orphans`/`widows` ≥ 2; headings never stranded at a page bottom.
- Footnotes: CSS footnote floats are not reliably supported. Render footnotes
  at the end of the containing page _section_ or as end-of-document notes,
  and record which choice was made in an ADR.
- `\pageref` and TOC page numbers: browsers don't expose layout page numbers
  to script. Either use `target-counter()` where it is supported or paginate
  ourselves (see below). Until then, render them as `??` with an info diagnostic.

**Browser support policy.** Chromium (Chrome/Edge) is the **reference print
engine** and the one the "Download PDF" fidelity guarantee applies to. Firefox
and Safari must remain _usable_ (editing, preview, a reasonable PDF). Before
relying on a paged-media feature, check its current support and say which
browsers it was verified in.

**Pagination in the preview.** The on-screen preview must show page boundaries
that match the PDF. Today it is a single long page, laid out at full size and
scaled with `transform: scale()`, never `zoom`. Zoom re-runs layout at the
smaller size and changes line breaks in some Chromium builds; a test checks
that the scaled preview breaks lines exactly like the full-size page. The
reader can zoom it (#127, `src/render/zoom.ts`): Automatic (fits the pane, at
most 100%), Page width, Text width (the margins out of view), or 25% to 400%,
from the bar above the document or, in the preview, Ctrl/⌘ `+`/`-`/`0`, Ctrl+wheel and pinch. That only changes
the transform's scale, so it never changes the PDF. For
on-screen pages, implement our own lightweight paginator in
`src/render/paginate/` rather than adding a polyfill dependency.

---

## 8. Diagnostics, linting and spelling

- A diagnostic is `{ range, severity: 'error'|'warning'|'info'|'hint', code, message, source: 'syntax'|'lint'|'spell'|'ref', fixes? }`.
  Codes are stable strings (e.g. `syntax/unclosed-env`, `lint/space-before-ref`,
  `spell/unknown-word`). They map to Monaco markers in `src/language/` only;
  `fixes` (text edits) become Monaco quick fixes there too (ADR 0011: e.g.
  adding a file to `\bibliography`).
- **Lint rules:** one file per rule in `src/latex/lint/rules/`, each with
  `meta` (code, default severity, description) and a pure `check(ast, ctx)`.
  Each rule ships with fixture-driven tests covering both positive and negative cases.
  Rules read prose through `src/latex/lint/prose.ts`, which skips math,
  verbatim, keys and arguments that aren't text. Done (ADR 0026): a tie
  before `\ref`/`\cite`, `"` used as a quote, `...` instead of `\ldots`,
  a hyphen in a number range, `$$` display math, duplicate labels; and
  a command from a package the preamble doesn't load (ADR 0029). Checks on
  notation and numbers (ADR 0041): references to unnumbered equations,
  labelled equations nothing refers to, symbols the text never introduces,
  one symbol written two ways or given two meanings, p-values, percentages,
  table totals and decimals, sample sizes, and impossible means. The
  parser's own errors explain themselves in plain English and carry
  one-click fixes (ADR 0029: braces, maths delimiters, special
  characters, environments, misspelt names, maths commands in text). Still
  candidates: unused labels, undefined refs, `\\` ending a paragraph,
  mismatched `\left`/`\right`.
- **Spell checking:** Monaco has **no** native spellcheck, and the browser's
  `spellcheck` attribute does not apply to it. We extract prose ranges from the
  AST (skipping commands, environment names, `\label`/`\ref`/`\cite` keys,
  math, verbatim, URLs, and comments if the user setting says so), tokenise them
  with `Intl.Segmenter`, and check them against a Hunspell-format dictionary
  (`.aff`/`.dic`) loaded in the worker. Suggestions appear as quick-fixes.
  Done (ADR 0027): `src/latex/spell/`, English with US and British
  spellings both accepted, in TypeScript (about 40 ms for 2,000 lines).
  Still to do: a per-document and a global ignore list, "add to
  dictionary", and other languages. The checker stays the prime candidate
  for a Rust/WASM crate if it ever blocks typing.

---

## 9. Security and privacy

- User LaTeX is **untrusted input**. The renderer builds the DOM with
  `createElement`, `textContent`, `setAttribute` and `createElementNS` (MathML).
  **Never** pass user-derived strings to `innerHTML`, `outerHTML`,
  `insertAdjacentHTML`, `document.write`, `eval` or `new Function`.
- URLs from `\href`/`\url` are validated: allow only `http:`, `https:` and
  `mailto:`. Reject `javascript:` and `data:`. `\includegraphics` never
  takes a URL: it names a file in the document's Images, and the only image
  sources in the preview are `blob:` URLs the app made for those files
  (`to-dom.ts` drops any other `src`; CSP `img-src 'self' data: blob:`,
  ADR 0013).
- Keep Boba's CSP meta tag. Tighten it over time (drop `'unsafe-inline'` for
  scripts) and add `worker-src 'self' blob:` as Monaco/Vite workers require.
  Document every relaxation in an ADR.
- No telemetry and no network calls with document content, except the
  user-initiated requests described in [docs/outbound/](docs/outbound/README.md):
  one file per feature that sends anything, saying to whom, when and exactly
  what. Every outbound request is listed there. A PR that adds or changes one
  adds or changes its file, and cites the ADR that allows it. A request that
  carries the document's text to a model needs the user's permission for that
  document as well as the action that sends it.
- Secrets (the assistant's API keys, the plugin's token) are kept for the
  session; if the user ticks Remember, they go to one vault
  (`src/storage/vault.ts`): the browser's password manager where it has one,
  else encrypted on this device in their own IndexedDB database. Never
  `localStorage`, backups or project folders.
- The AI-use record (ADR 0040) stays in the browser and its backups. Documents
  live in OPFS/IndexedDB on the user's device.
- Share for feedback (ADR 0031) uploads nothing: the document goes in the
  link's #fragment, which browsers never send to a server, and the reviewer's
  comments come back the same way; whoever has the link can read the document.

---

## 10. Test-driven development and testing

### TDD is mandatory

Every change, whether a feature or a bug fix, follows **red → green → refactor**:

1. **Red.** Write the test that describes the behaviour, run it, and _see it
   fail for the right reason_. Pick the lowest layer that can express it:
   a unit test for pure logic, a functional e2e spec for a user-visible
   behaviour, a visual snapshot for appearance.
2. **Green.** Write the minimum code that makes it pass.
3. **Refactor.** Clean up with the suite green.

Commit the test with (or before) the code that satisfies it. A PR that adds
behaviour without a test that would have failed without it is incomplete.
Never weaken, skip, `.only`, or delete a test to get CI green. Do not update a
snapshot to "make it pass" unless the visual change is intended, and say so in
the commit message.

### Test suites

| Suite                | Location                       | Runner                        | Command                              | Runs against                                                            |
| -------------------- | ------------------------------ | ----------------------------- | ------------------------------------ | ----------------------------------------------------------------------- |
| **Unit**             | `src/**/*.test.ts` (colocated) | `node --test`                 | `npm test` / `npm run test:coverage` | TS source directly, no browser                                          |
| **E2E (functional)** | `e2e/specs/`                   | Playwright                    | `npm run e2e`                        | Vite dev server **and** production build                                |
| **Smoke**            | `e2e/smoke/`                   | Playwright                    | `npm run e2e:smoke`                  | production build                                                        |
| **Visual snapshots** | `e2e/visual/`                  | Playwright `toHaveScreenshot` | `npm run e2e:visual`                 | production build, in the pinned container                               |
| **Embed**            | `e2e/embed/`                   | Playwright                    | `npm run e2e:embed`                  | the embed package (`dist-embed/`) in a host page with a strict CSP      |
| **Pages**            | `e2e/pages/`                   | Playwright                    | `npm run e2e:pages`                  | GitHub Pages build under `/latex-emulator/`; the live site after deploy |
| **Zotero**           | `zotero-plugin/integration/`   | `node --test`                 | `npm run test:zotero`                | the built `.xpi` in a real, headless Zotero (`ZOTERO_DIR`, Xvfb)        |

- **Unit.** Pure modules (`src/latex/**`, `src/render/` helpers, `src/util/`,
  `zotero-plugin/src/` outside `zotero/`) have **≥ 90 % line, branch and function coverage**, enforced by
  `npm run test:coverage`. Components and the vendored Boba router are
  excluded from the gate because they need a browser; e2e covers them.
  Keep logic out of components so it can be unit-tested.
- **E2E.** Real user flows: typing updates the preview, diagnostics appear as
  Monaco markers, quick-fixes apply, the layout responds to width, and offline
  reload works. Use role/label locators (`getByRole`, `getByLabel`) rather than
  CSS where possible. Set editor content with `setSource()` from
  `e2e/support/editor.ts`. It pastes, because typing a multi-line document
  triggers Monaco's auto-indent, and then asserts the exact text.
- **Smoke.** A handful of fast checks (< 10 s total) proving a build is alive:
  it boots with no console errors, page errors or failed requests, an edit
  reaches the preview, and routing works. If a smoke test fails, nothing else matters.
- **Visual snapshots.** These cover the app chrome at desktop and mobile
  sizes, the preview page, and the preview page under
  `page.emulateMedia({ media: 'print' })`. Baselines live in
  `e2e/visual/__screenshots__/` and **must be generated in the pinned
  Playwright container** (`mcr.microsoft.com/playwright:v<version>-noble`),
  because fonts and the Chromium build change pixels. Generate them with
  `npm run e2e:visual:update` (Docker) or the **"Update visual baselines"**
  GitHub workflow. Never commit baselines generated on a host OS.
  Comparisons are exact (`maxDiffPixels: 0`): the pinned image renders
  deterministically, and a ratio tolerance once let a whole new control
  (156 changed pixels) pass silently.
- **Fixtures and print fidelity.** `fixtures/<name>/` holds `input.tex` and
  real-`pdflatex` references: `reference.pdf`, `reference-page-N.png`, and
  `reference-lines.json` (every line's and word's box from
  `pdftotext -bbox-layout`). Regenerate them with `scripts/make-reference.sh`
  (needs TeX Live and poppler; see `fixtures/README.md`).
  `e2e/specs/print-fidelity.spec.ts` renders each fixture and asserts that:
  - every line breaks where pdflatex breaks it;
  - checked lines start within **0.5pt** horizontally (1pt for centred
    lines and centred or right-aligned table cells, whose start depends on
    their own width) and sit within **1pt** vertically.

  A fixture whose line breaks need something CSS can't do yet (TeX's
  interword shrink and hyphenation patterns, i.e. Knuth–Plass) declares a
  `knownLineBreakGap` reason: its line-break check still runs as an expected
  failure (`test.fail`), so it turns red once fixed. Its positions are still
  checked. `natbib-basic` is the only one today. Likewise
  `knownPositionGaps` lists checked lines known to miss the position
  tolerance, asserted in an expected-failure test (`math-basic`: the line
  after a `\sqrt` display). Fixtures can also check equation numbers
  (`eqnos`) and skip display-math lines in the line-break check
  (`displayLines`). A fixture's `images/` folder is added to the
  document's Images before rendering (`figure-basic`). `codeLines` checks
  each listing line's first glyph and baseline (`listings-basic`), and
  `algLines` each algorithm line's, its comment's right edge and its ▷
  (`algorithm-basic`, whose `algBodies` skip the line-break check; one
  long comment's ▷ is a declared `triangleGap`).
  Tighten these tolerances as fidelity improves; never loosen them to get
  green. `page.pdf()` is a **test-only** tool; the app itself uses `print()`.

### Before every push

```bash
npm ci
npm run typecheck            # tsc -p .
npm run lint                 # oxlint + prettier --check
npm run audit                # no high/critical advisories in runtime deps
npm run test:coverage        # unit tests + coverage gate
npm run build                # vite build
npm run e2e:smoke            # smoke (Docker, pinned image)
npm run e2e                  # functional e2e, dev + prod (Docker)
npm run e2e:visual           # visual snapshots (Docker)
npm run e2e:embed            # the embed package in a strict host page (Docker)
npm run e2e:pages            # Pages build served under /latex-emulator/ (Docker)
npm run check:projects       # project folders compile in pdflatex (needs TeX Live)
npm run test:zotero          # the Zotero plugin in a real Zotero (needs ZOTERO_DIR, Xvfb)
# when crates/ exists:
cargo fmt --check && cargo clippy --all-targets -- -D warnings && cargo test
npm run build:wasm           # wasm-bindgen → src/wasm/ (also regenerates ts-rs bindings)
```

The e2e scripts run in the pinned Playwright container (`scripts/playwright-docker.sh`);
`e2e:host`, `e2e:smoke:host`, `e2e:embed:host` and `e2e:pages:host` run on the host for quick
iteration. Either way the test browser cannot reach the internet: every
request outside localhost (and the live Pages host) goes to a dead proxy,
and Chromium's sandbox is on except as root (ADR 0017). Mock outside
services with `page.route`; never let a test depend on the network.

Where Chromium/Playwright browsers are preinstalled, do not reinstall them;
`playwright.config.ts` falls back to the newest installed Chromium. Otherwise
run `npx playwright install --with-deps chromium`.

### GitHub Actions

**`ci.yml`** runs on every PR (also one stacked on another PR, §13), and is called by `deploy.yml` on every push to
`main`. Its jobs run in parallel, and all must pass:

- **Unit:** typecheck, lint, runtime dependency audit, `test:coverage`, build (Node 25).
- **LaTeX projects:** installs TeX Live and runs `npm run check:projects`:
  the starter document and every fixture, exported as the app's project
  folder, compile with pdflatex + bibtex with no undefined citations or
  references (ADR 0015). Their arXiv packages compile without bibtex, and
  each `.bbl` is byte for byte bibtex's (ADR 0037).
- **Zotero:** downloads a pinned Zotero for Linux and runs
  `npm run test:zotero` under Xvfb: the freshly built plugin in a clean
  profile, driven over HTTP (ADR 0024). On failure it uploads Zotero's log.
- **Playwright (smoke)**, **(e2e)**, **(visual)**, **(embed)**, **(pages)**: each runs in the
  pinned Playwright container and uploads its report and diffs as an artifact.

**`deploy.yml`** (push to `main`, or manual) runs CI, then builds with
`npm run build:pages` (absolute base `/<repo>/`, `404.html` SPA fallback, the
embeddable components under `embed/`),
deploys to **GitHub Pages** with `actions/deploy-pages`, then runs the `pages`
suite against the live URL (`PAGES_URL`). See ADR 0002. One-time setup: in the
repo's Settings → Pages, set the source to **GitHub Actions**.

**`uplift.yml`** (called by `deploy.yml`, every six hours, or manual) audits
how safely agents can work here (ADR 0042). It only reads. `deploy.yml`
publishes its report as the cockpit at `/latex-emulator/uplift/`.

In every workflow: pin actions to a full commit SHA with the version in a
comment, declare `permissions:`, and check out with
`persist-credentials: false` unless the job pushes. `.npmrc` turns install
scripts off, which also turns off `pre`/`post` scripts around `npm run`.

When Rust crates arrive, a **Rust** job (fmt, clippy, test, wasm build) joins
them. `visual-baselines.yml` is a manual (`workflow_dispatch`) workflow that
regenerates snapshot baselines in the pinned image and commits them to the
chosen branch.

---

## 11. PWA requirements

- `public/manifest.webmanifest` with name, icons (192/512 + maskable),
  `display: standalone`, `start_url` and `scope` relative to `BOBA_BASE_URL`.
- A **hand-written** `public/sw.js`, not a plugin-generated one. It precaches
  the app shell, Monaco chunks, worker, WASM, fonts and dictionaries, using a
  versioned cache name, and cleans up old caches on `activate`. After
  `vite build`, `scripts/precache.ts` writes the build's file list and
  version into it (ADR 0021). Same-origin requests are answered from the
  cache first, except the cockpit under `uplift/` (ADR 0042), which always
  comes from the network; other origins are never cached. A new release waits for the
  user's Reload; it never swaps code under an open document.
- The app must be fully functional offline after first load, including
  diagnostics, spelling, preview and PDF.
- Persist documents, `.bib` files and images in IndexedDB (`src/storage/`,
  ADRs 0005, 0007 and 0013), falling back to
  memory when IndexedDB is unavailable. The app may be open in several tabs
  across a schema upgrade: every connection closes on `versionchange`
  (after saving, then the tab turns read-only), and a blocked upgrade shows
  a notice instead of hanging (`e2e/specs/upgrade.spec.ts`).
- Browser storage is never the only copy (ADR 0019). The app asks for
  persistent storage (`navigator.storage.persist()`) after the first save,
  shows the storage status in the explorer, and backs up and restores the
  whole workspace as one zip. A restore merges and never overwrites newer
  work. A failed save is reported, never silent. `localStorage` holds only
  small preferences (open document, explorer state, preview zoom, last
  backup time).
  Open and save `.tex` files with `<input type=file>` and a download link.
  Pasted rich text (Word, Google Docs, web pages) and Markdown (a
  chatbot's answer) arrive as LaTeX; one undo gives the plain text
  (ADR 0030). A document is shared for feedback as a link that holds
  it; the reviewer's comments come back as a link too (ADR 0031).
  Download also writes the document as a `.docx` for co-authors who use
  Word, with editable equations and their changes tracked (ADR 0038).
  The same Import button takes a project `.zip` from Overleaf or Prism:
  each project in it becomes a document with its figures and `.bib`
  entries, `\input`/`\include` files merged in, and a report of what
  the emulator doesn't support (ADR 0028).
  The Download menu's arXiv package holds the `.tex`, its `.bbl` and the
  figures used, after a report of what arXiv would refuse (ADR 0037).
  In Chromium, a document's project folder can be saved to and opened from
  a folder on disk with the File System Access API (ADR 0015 phase B); a
  change made in the folder is never overwritten without asking. Saved
  versions go to its `versions/` folder once each, never overwritten, and
  come back when the folder is opened (ADR 0015 B2). A project
  folder's `.bib` files hold only the entries the document cites; the
  browser's library is the one store of entries (ADR 0020).

---

## 12. Performance budgets

- Keystroke → markers updated: **< 150 ms** p95 for a 2,000-line document.
- Keystroke → preview updated: **< 300 ms** p95 (debounced; render only
  changed top-level blocks where possible).
- Main thread long tasks during typing: none > 50 ms.
- Initial load (excluding Monaco): JS < 150 KB gzip (currently ~22 KB). Load
  only Monaco's core editor worker; do **not** bundle Monaco's TS/JSON/CSS/HTML
  language services. Import Monaco only through `src/language/monaco.ts`,
  never `monaco-editor` or `editor.main` directly (ADR 0004).

---

## 13. Workflow

- Branch from `main`; one focused change per PR; conventional, descriptive
  commit messages explaining _why_.
- Open a pull request with the template's headings. Work by an agent says so:
  its commits end with a `Co-Authored-By:` line naming the model, and its
  pull request says who asked for it. Keep those lines when rewording.
- Architectural choices (new dependency, Rust migration, CSP change, a
  rendering trade-off like footnote placement) get a short ADR in
  `docs/decisions/NNNN-kebab-title.md`: Context, Decision, Consequences.
- When you add a supported command, update the registry, add tests and a
  fixture snippet, and tick it off in §6 if it changes a tier's status.
- Work test-first (§10). The PR description lists the tests added and which
  suites they belong to.
- Keep this file current. If a change makes any statement here false, update
  AGENTS.md in the same PR, unless lanes are running in parallel (below).
- [`docs/backlog.md`](docs/backlog.md) says where open work is listed: one
  file per area in `docs/backlog/`, with what is in progress (and where it
  stands), what is next, and deferred follow-ups. Read the area's file when
  picking work up; update it in the PR that starts, finishes or defers an item.

### Parallel lanes and stacked PRs

Several agents may work at once, each in a **lane**: an area of the code with
its own backlog file, a reserved range of ADR numbers, and a stack of PRs.
`docs/backlog.md` lists the lanes. So that their PRs don't conflict:

- **Documents.** A lane's PR edits only its own `docs/backlog/<area>.md`, its
  own ADRs, and its own files in `docs/outbound/` (§9). It does not edit
  AGENTS.md or `docs/backlog.md`: under **For AGENTS.md** in its backlog file
  it writes the sentence that should change, and the repository lane moves
  these over between waves.
- **Code.** Stay in the files the lane owns. To change another lane's file,
  ask that lane.
- **Stacks.** One branch and one PR per step; each PR's base is the branch of
  the PR below it, and the bottom one's base is `main`. Keep the stack linear:
  rebase (`git rebase --update-refs`, then push with `--force-with-lease`),
  never merge `main` into a stack branch. Never squash a PR that has others
  stacked on it, or theirs will conflict.
- **CI** runs on every PR, whatever its base. `main` has no required checks,
  so look at a PR's checks before merging it.

---

## 14. Build order (roadmap)

1. ✅ Scaffold from Boba; strip demo pages; app shell with editor | preview
   split (textarea placeholder editor, iframe preview, placeholder
   plain-text renderer); unit/e2e/smoke/visual suites and CI; GitHub Pages
   deployment with post-deploy smoke tests.
2. ✅ (done before Monaco, by request) Lexer, error-tolerant parser, AST with
   ranges, command registry, syntax diagnostics; class geometry from
   `size1x.clo`; Tier-1 renderer; Latin Modern fonts; `@page` print and the
   Download PDF button / Cmd/Ctrl+P; `pdflatex` reference fixture and
   print-fidelity tests.
3. ✅ Monaco integration: curated core editor and editor worker, loaded
   lazily; Monarch LaTeX grammar; parser diagnostics shown as markers with
   hover messages (ADR 0004).
4. ✅ Documents: VS Code-style explorer (Ctrl/⌘+B), new/open/rename/delete,
   autosave to IndexedDB, `.tex` import and download (ADR 0005).
5. ✅ Versions and preprints. Semantic-version snapshots (patch by
   default, minor/major on request; the first follows the bump, 0.0.1 for
   a patch), status labels (submitted, published…) kept apart from the
   number, a version history, version `.tex` downloads, and Download
   Preprint with a footer stamp of label or "Preprint", version, date and
   SHA-256 of the exact `.tex` source, and a diagonal watermark of the
   label or "PREPRINT" on every page, none once published (ADR 0006).
6. Citations and bibliography. ✅ natbib (`\cite`, `\citep`, `\citet`,
   `\citeauthor`, `\citeyear`, `[pre][post]` notes), a `.bib` library in
   IndexedDB, `\bibliography` + `\bibliographystyle` through a BibTeX
   emulator that matches real bibtex byte for byte, checked against real
   pdflatex (ADR 0007). ✅ Add references by DOI, doi.org/publisher/arXiv
   link or URL (doi.org content negotiation), `.bib` cleaning, and keys in
   Better BibTeX's `author_topic_year` form (ADR 0008).
7. ✅ Zotero: search the local Zotero 7 API on localhost:23119 or the
   zotero.org web library (user ID + session-only API key) and add results
   to a `.bib` file (ADR 0009). Checked against a real Zotero: it refuses
   requests from web pages, so the local option explains that and points to
   the web library or a `.bib` export. ✅ Citation
   typeahead from the library and (opt-in) Zotero, key hovers, and quick fixes
   for an unlisted or missing `\bibliography` (ADR 0011).
8. ✅ Math: TeX → MathML Core with Latin Modern Math (`equation`, `align`,
   `gather`, `multline`, fractions, roots, matrices…); numbered displays;
   `\label`/`\ref`/`\eqref` in two passes; `\tableofcontents` (ADR 0010).
9. ✅ Figures and tables. `tabular`, `booktabs`, the `table` float and
   `\caption`, checked against pdflatex, with ties at TeX's width
   (ADR 0012). The `figure` float and `\includegraphics` from per-document
   Images folders (upload, drag-and-drop, paste, reuse across documents
   without copies; IndexedDB), checked against pdflatex (ADR 0013). Later:
   Zotero attachments, `\includegraphics` typeahead.
10. ✅ Code. `listings` (`lstlisting`, `\lstinline`), checked against
    pdflatex (ADR 0014). `algorithm` + `algpseudocode` for pseudocode,
    checked against pdflatex (ADR 0016). No invented `\code` command.
11. `elsarticle` class (Elsevier), checked against pdflatex. ✅ Phase A,
    `preprint` mode: front matter, headings, footer, natbib, `.bst` styles
    (ADR 0018). Still to do: `review`, `1p`/`3p`/`5p`, the class's lists,
    theorems and captions.
12. The starter document becomes a tour of every supported feature (updated
    alongside each step above).
13. Language worker (parsing and diagnostics off the main thread), lint rules,
    completion/hover, spell checking, pagination-accurate preview.
    ✅ The language worker and the first six lint rules, with quick fixes
    (ADR 0026); then the syntax diagnostics and the typeahead index moved
    into it. ✅ Spell checking in the worker, with corrections as quick
    fixes (ADR 0027).
    ✅ Completion from the registry: commands after a backslash,
    environments in `\begin{`/`\end{`, and labels in `\ref{`
    (`src/language/latex-completions.ts`, #128).
    ✅ Project zip export with a CI check that the sample compiles in real
    pdflatex (ADR 0015, phase A). ✅ The arXiv package and its pre-flight
    report (ADR 0037, the first part of #51). ✅ Offline-first PWA: service worker,
    update prompt, installable manifest (ADR 0021).
14. The writing assistant (ADR 0023). ✅ Step 1: a chat pane (pinned or
    floating, resizable, Ctrl/⌘+Alt+B), Assistant setup, and Claude,
    OpenRouter, Gemini and local llama.cpp providers, with keys remembered
    in the browser's password manager (else encrypted on this device) and
    the document sent only where allowed.
    ✅ Insert a suggested block at the cursor (or over the selection) and
    ask about the selected lines (Ctrl/⌘+Shift+A).
    ✅ Comments (ADR 0025): threads on a selection (Ctrl/⌘+Alt+M), their
    own underline, kept in step with edits, in the browser and its
    backups, never in the `.tex`. ✅ Tools in the chat (ADR 0025): the
    model reads the document, comments, and searches Zotero and writes
    zettels through the plugin, with each provider's tool calling.
    ✅ The reviewing agent (ADR 0025): "Review as I write" per document
    and "Review whole document"; each changed paragraph reviewed once
    (comments, replies, its own threads resolved, zettels into
    `zk/inbox`). ✅ Small edits and checked citations (ADR 0034): the
    model proposes a word, a phrase or a sentence, applied or dismissed
    from the chat; one-click requests on the selection; every citation it
    suggests is looked for in the library and Zotero, and an undefined
    citation's quick fixes offer the closest real references. ✅ Inline
    suggestions (ADR 0036): grey text while typing, Tab accepts, off by
    default per document.
    ✅ The citation checker (ADR 0039): retraction notices from Crossref,
    and each citing sentence checked against its source's text,
    annotations and abstract in Zotero; findings are comments.
    ✅ Track changes and the review margin (ADR 0035): edits recorded per
    document, accepted or rejected from cards beside the editor, which
    also hold the comments; an edit applied from the chat is recorded as
    the assistant's.
    ✅ The AI-use record (ADR 0040): each accepted block with its model and
    how much of it survives, a disclosure statement, and a report per
    version. Next: style rules, profiles, audits, Z3.

**Rule for every feature above:** the document stays standard LaTeX that
compiles with pdflatex and the named CTAN packages. Browser conveniences
(storage, Zotero, image import, preprint stamping) live in the app, never as
new LaTeX syntax.
