# 0027: Spell checking

## Context

AGENTS §1 and §8 promise spell checking of prose, never of commands,
keys or math. Monaco has none, and the browser's `spellcheck` attribute
doesn't reach it. The language worker (ADR 0026) already parses the
document and extracts the prose for lint.

## Decision

- **Dictionaries.** The SCOWL-derived Hunspell dictionaries `en_US` and
  `en_GB` (the "ise" variant), as packaged by `wooorm/dictionaries`
  (2020.12.07), in `src/assets/dict/` with their licences alongside
  (SCOWL's permissive notices, MIT and BSD). Both share one affix file.
  Vite fingerprints them and the service worker precaches them (ADR 0021),
  so spelling works offline; about 1.1 MB, roughly 300 KB compressed.
- **US and British spellings are both accepted.** The documents this
  app was built for are written in British and Australian English
  (`emphasised`, `colour`), and the emulator doesn't read babel's
  language options yet. Accepting either spelling means no false alarms
  for any English writer; it doesn't catch a mix of the two, which isn't
  a spelling error. Choosing the variant from babel/polyglossia comes
  later, with other languages.
- **Our own checker, in TypeScript** (`src/latex/spell/hunspell.ts`): the
  subset of the Hunspell affix format these dictionaries use: prefixes
  and suffixes with conditions and cross products, `TRY`, `ICONV`, `REP`
  and `NOSUGGEST`. Compounding (only for ordinals like 21st, which we
  never check) is ignored. Every stem's forms are expanded at load
  (about 120 ms in Node, once, in the worker), so a check is a set
  lookup. Suggestions try swapped letters, the `REP` table, then single
  edits with the `TRY` letters, in the word's own capitalisation, at most
  five, cached per word. No dependency: `nspell` would be one, and the
  subset is about 200 lines.
- **What is checked** (`words.ts`): the prose lint reads (`lint/prose.ts`:
  no math, verbatim, comments, keys, labels, URLs, or non-text
  arguments), split into words with `Intl.Segmenter`. Left out: words
  with digits or dots (`2nd`, `g.c.d`, `example.org`), acronyms in
  capitals, single letters, and pieces of a word split by an accent
  command (`caf\'e`). A short list of LaTeX words (`LaTeX`, `BibTeX`,
  `natbib`…) is added (`extra-words.ts`).
- **Findings** are `spell/unknown-word`, severity `info`, with each
  suggestion as a quick fix. The worker loads the dictionaries after it
  starts; when they arrive it analyses the latest text again and sends
  that version's findings again, so the first markers need no new edit.

## Consequences

- 2,000 lines check in about 40 ms in Node, inside the worker's 50 ms
  budget (AGENTS §2). Rust/WASM only if that changes.
- The starter document and the fixtures' prose have no false alarms
  beyond real names and field terms (Odum, emergy, EROI), which a
  personal dictionary will handle.
- Not yet: per-document and global ignore lists and "add to dictionary"
  (they need a command-style quick fix, beyond ADR 0011's text edits,
  and storage in the workspace and its backups), other languages, and
  checking comments.
