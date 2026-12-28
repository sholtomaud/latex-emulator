# Checks and the reviewing agent

Open work on lint rules, spelling, the language worker, the editor, the reviewing agent and the citation checker. How these files work: [backlog.md](../backlog.md).

## In progress

- **Citation checker** (#57, ADR 0039): done. Follow-ups: sources through
  Google Scholar and university library access (#63), primary sources
  where a review is cited, better passage finding for long papers, and
  forgetting a deleted document's hashes.
- **Notation and number checks** (#83, #61, ADR 0041): twelve lint rules
  are done. Follow-ups: a notation table to insert (needs a command in the
  app), units, numbers in the text against the tables, GRIMMER, and the
  model passes (after #56).

## Next

- **Local style rules** (ADR 0023, tier a; the lint framework they plug
  into is done, ADR 0026): lint rules with no model, set
  by a style profile. They cover `Supervisor++`'s mechanical rules:
  banned constructions, fillers, the quotation protocol, rhythm, and
  em-dash density.
- Steps 12–13 of AGENTS §14. Done: the language worker, the first six
  lint rules, the syntax diagnostics and typeahead index in it (ADR 0026),
  and spell checking (ADR 0027). Spelling follow-ups: per-document and
  global ignore lists and "add to dictionary" (a command quick fix, beyond
  ADR 0011's text edits), the language from babel/polyglossia options,
  and comments optionally checked. The starter-document tour is still to
  do.

## Deferred follow-ups

- `\usepackage` validation: AGENTS §6 says unknown packages warn, but no
  package is checked today (found during step 10b).
- Large references libraries: the lag with a 10,000-entry `.bib` is
  fixed. `src/latex/bibtex/bib-cache.ts` parses each library text once
  while it is unchanged and indexes its keys, so renders no longer
  re-read the library and undefined citations no longer scan it.
  `node scripts/bench-citations.ts` measures it: per render 148 → 20 ms
  with 400 citations, and 1.7 s → 15–52 ms with undefined citations or
  while a key is typed. The typeahead index is now built in the language
  worker (ADR 0026). Still on the main thread: one document parse per
  completion or hover (`citeContextAt`, ~10 ms at 2,000 lines), which has
  to stay synchronous for Monaco. Rust/WASM for `parseBib` only if it
  still blocks after that (AGENTS §2).
- Monaco grammar: don't highlight the inside of `lstlisting`/`verbatim` as
  LaTeX.
