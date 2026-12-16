# 0029: Plain-English errors with one-click fixes

## Context

LaTeX's error messages are the main reason newcomers give up on it (#89).
The parser already knows where each problem is and why, and Monaco shows a
diagnostic's `fixes` as quick fixes (ADR 0011). Most of the parser's
errors still said what was wrong in LaTeX's own terms and offered no fix.

## Decision

- **Messages say what to do.** A special character outside its place says
  what the character is for and how to print it. A maths command in text
  (`\alpha`, `\frac`) says it only works in maths. A name one or two
  letters off a known command or environment says "Did you mean …?".
- **Fixes for the common errors**, worked out by the parser itself from
  ranges it already has (`src/latex/parser/fixes.ts`):

  | Error                           | Fixes                                                                                                                                                                                                                                                   |
  | ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
  | `&`, `#`, `_`, `^` in text      | Escape it (`\&`, `\_`, `\textasciicircum{}`). For `_` and `^`, first offer to put the word in maths (`$x_1$`).                                                                                                                                          |
  | stray `}`                       | Remove it.                                                                                                                                                                                                                                              |
  | unclosed `{`                    | Close it at the end of the line, before any comment, or remove it.                                                                                                                                                                                      |
  | unclosed `$`, `\(`              | Close it at the end of the line.                                                                                                                                                                                                                        |
  | unclosed `\[`, `$$`             | Close it where the parser stopped, before the blank line.                                                                                                                                                                                               |
  | `\end` with no `\begin`         | Remove it.                                                                                                                                                                                                                                              |
  | unclosed environment            | Add `\end{name}` before the outer `\end`, or at the end of the file.                                                                                                                                                                                    |
  | misspelt command or environment | Change it to the nearest known name, in the `\begin` and the `\end`. The first letter must match and the name must be at most one edit away (two for names over five letters), so a real but unsupported command is never "corrected" into another one. |
  | maths command in text           | Wrap it, with its arguments, in `$…$`.                                                                                                                                                                                                                  |
  | `\ref` to a missing label       | Change it to the nearest label (render pass, which knows the labels).                                                                                                                                                                                   |

- **A missing `\usepackage` is a lint rule** (`lint/missing-package`). The
  emulator renders `\includegraphics` without graphicx, but pdflatex stops
  with "Undefined control sequence". The rule maps each command and
  environment to the packages that define it. The source of each mapping
  is cited in the rule: graphicx, booktabs, listings, amsmath, amsfonts or
  amssymb, algpseudocode and algorithm, natbib (elsarticle.cls loads it
  itself), hyperref and url. It reports the first use of each missing
  package. Its fix inserts the `\usepackage` after the last one in the
  preamble, or after `\documentclass`. It doesn't run on a fragment with
  no `\documentclass`. The starter document and every fixture compile in
  real pdflatex (ADR 0015) and raise none of these.

## Consequences

- Most errors a newcomer makes can be fixed with Ctrl/⌘+. and one click.
- Not done yet, from #89: reading a real pdflatex log ("Undefined control
  sequence on line 212") and pointing it at the source line with the same
  explanations. That waits for a place to paste or load a log, likely the
  submission pre-flight (#51).
