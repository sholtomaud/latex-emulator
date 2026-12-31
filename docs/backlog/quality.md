# Checks and the reviewing agent

Open work on lint rules, spelling, the language worker, the editor, the reviewing agent and the citation checker. How these files work: [backlog.md](../backlog.md).

## In progress

- **The quality pipeline** (#56, ADR 0050): done. Follow-ups: ignoring one
  finding for good, checking one section at a time, and the model checks
  #58, #59, #60 and #111 bring.
- **Citation checker** (#57, ADR 0039): done. Follow-ups: sources through
  Google Scholar and university library access (#63), primary sources
  where a review is cited, better passage finding for long papers, and
  forgetting a deleted document's hashes.
- **Notation checks** (#83, ADRs 0041 and 0051): done, with units, the
  notation table and the model's part. Follow-ups: Greek symbols in
  `lint/symbol-unit`, and siunitx once the emulator supports it.
- **Number checks** (#61, ADRs 0041 and 0052): done, with GRIMMER, numbers
  quoted from tables, and the model's part. Follow-up: recomputing results
  from data files needs Python in the browser (#94).

- **Style profiles** (#62, ADR 0071): done. Follow-ups: profiles in
  workspace backups and project folders, updating a profile from a web
  address, line spacing and margins as rules (they need setspace and
  geometry), sentence rhythm, and rules on quotations.

- **Counts under the editor** (#230): done: words (and of the selection),
  sections, figures, tables, equations, works cited, errors and warnings,
  and the cursor's place. A word goal (#240), set from the word count and kept
  as `% goal: 3,000 words` under `\begin{document}`; a limit stated there in
  words shows the same way. Follow-ups: pages, which need a layout pass, and
  goals for single sections.

## Next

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

## For AGENTS.md

- §5: add `src/stats/` (what a document holds, for the footer under the
  editor: pure and tested, counted in the language worker) and
  `editor-footer/` (#230).
- §5: add `src/quality/` (the quality pipeline, ADR 0050: readiness per
  section, checked fixes, model checks; pure and tested, and its browser
  wiring), `src/latex/sections.ts` and `quality-panel/` (Readiness, in the
  Comments view).
- §8: add the unit rules (ADR 0051): a space before a unit, one way to
  write it, upright, and one quantity for one symbol.
- §8: add GRIMMER and numbers quoted from tables (ADR 0052).
- §5: add `style-panel/` (House style, in the Comments view).
- §8: rules can be switched off or made more or less serious by a style
  profile, which also sets the style rules' limits (ADR 0071): words to
  avoid, long sentences, em dashes, required sections, and the class and
  reference style. A rule reads it from `ctx.style`.
- §14: step 14's “Next: style rules, profiles, audits” are done; Z3 is left.
- §8: a fix that a lint rule offers alone may be applied without asking
  (ADR 0050), so a rule with doubts about its fix offers it with another
  or not at all.
