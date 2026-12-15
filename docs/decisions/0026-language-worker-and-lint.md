# 0026: The language worker and lint rules

## Context

AGENTS §1 promises lint warnings and §4 puts lexing, parsing, linting and
spelling in a module Web Worker. Neither existed: the only diagnostics
were the parser's and the renderer's, computed by the preview's render on
the main thread, and `src/latex/lint/` didn't exist. The backlog's local
style rules (ADR 0023, tier a) need a lint framework to plug into, and
spelling (AGENTS §8) needs the worker.

## Decision

- **Lint rules**, one file per rule in `src/latex/lint/rules/`, each a
  `LintRule`: `meta` (stable `lint/…` code, default severity, description)
  and a pure `check(root, { source })`. `lint.ts` lists them and runs them
  all, findings in source order. The first six are chktex classics:

  | Code                     | Severity | Fix                                            |
  | ------------------------ | -------- | ---------------------------------------------- |
  | `lint/tie-before-ref`    | info     | the space becomes `~`                          |
  | `lint/ellipsis`          | info     | `\ldots` (`\ldots{}` before a space or letter) |
  | `lint/number-range-dash` | info     | `10--15`                                       |
  | `lint/straight-quote`    | warning  | ` `` ` or `''` by position                     |
  | `lint/duplicate-label`   | warning  | none                                           |
  | `lint/display-dollars`   | info     | `\[…\]`                                        |

  Style findings are `info`, so they are blue and quiet; only what
  changes the output wrongly (a `"`, a reused label) is a warning.

- **Prose** (`prose.ts`) is what text rules read: math, verbatim,
  comments, keys, labels, URLs (registry `raw` arguments), environment
  arguments, and the arguments of package, file, length and definition
  commands are left out. `\multicolumn`'s count and column spec and
  `\href`'s URL are left out too. A run is one paragraph's inline content
  at one level, with skipped nodes kept in place so rules can see what is
  next to what. Spelling will use the same extraction.
- **The worker** (`src/workers/language.worker.ts`) is a module worker
  that only forwards to `language-protocol.ts` (pure, tested): an
  `analyze` request `{ version, source }` gets `{ version, diagnostics }`
  from `src/latex/analyze.ts`. Vite bundles it as its own file, so the
  service worker precaches it like any other (ADR 0021); `default-src
'self'` already allows it, so the CSP is unchanged.
- **The client** (`language-client.ts`) numbers every text it sends and
  reports only the answer for the latest, with the exact text it was for;
  older answers are dropped (AGENTS §4). `language-service.ts` sends the
  editor's text 100 ms after it stops changing.
- **Two producers, one set of markers.** The diagnostics store keeps the
  preview's findings and the worker's side by side, each with the text it
  was computed for. The editor shows them (`diagnosticsFor`) once both
  match its text; until then it keeps the markers it has, which Monaco
  moves with the edits, so typing doesn't make markers flicker. If the
  worker fails to start or crashes, lint is off and the preview's
  findings show alone.

### Step 2: syntax diagnostics and citation lookups (December 2026)

- **Syntax diagnostics** (the parser's and the document structure's) come
  from the worker's `analyze` too. The preview reports only what rendering
  finds (`RenderResult.renderDiagnostics`: references, citations, the
  bibliography); without a worker it reports them all. `diagnosticsFor`
  shows each finding once, so the moment before the worker's first answer
  has no duplicates.
- **Citation lookups.** The worker receives the references library on
  every change (`library`, versioned) and indexes it there, off the main
  thread (35–150 ms for a large library), sending the entries back.
  Typeahead and hovers then find the key at the cursor (`citeContextAt`)
  and match the entries (`citeLookup`, pure) on the main thread,
  synchronously. A first version asked the worker for each lookup, but
  Monaco drops a trigger character (`,`) typed while an asynchronous
  completion request is pending, so the next key's suggestions never
  came (found by `cite-typeahead.spec.ts` on the host). The one parse per
  lookup stays on the main thread: about 1 ms for the starter document,
  about 10 ms for 2,000 lines. Without a worker, or before its first
  answer, the index is built on the main thread as before.

## Consequences

- Lint costs the main thread nothing. A 2,000-line document analyses in
  about 11 ms (median, Node on the dev container), well inside the 50 ms
  budget (AGENTS §2).
- The text is still parsed twice, in the worker and in the preview's
  render, but the main thread no longer parses for anything else.
  Rendering from the worker's tree would need the AST passed back by
  structured clone; that waits until profiling says the second parse
  matters.
- Markers wait for the slower of the two producers. Both answer within
  the 150 ms keystroke budget for ordinary documents.
- There are no lint settings yet. Style profiles (ADR 0023, tier a) will
  turn rules on and off and set their severity; the rule interface
  doesn't change for that.
- Not yet: unused and undefined labels (the renderer reports undefined
  references today), `\\` ending a paragraph, mismatched `\left`/`\right`.
