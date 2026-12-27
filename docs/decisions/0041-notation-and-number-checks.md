# 0041: Checks on notation and numbers

## Context

#83 asks for consistency checks on equations and notation, and #61 for a
checker of data and numbers, "deterministic checks first". Both read what
the parser already has, so they fit the lint framework (ADR 0026). A rule
that guesses is worse than none here: a false alarm about someone's
statistics costs trust in every other finding.

## Decision

Twelve rules in `src/latex/lint/rules/`, run in the language worker like
the rest. Each reports only what can be decided from the source, and says
nothing when a construct isn't one it knows.

| Code                         | Severity | Reports                                                            |
| ---------------------------- | -------- | ------------------------------------------------------------------ |
| `lint/unnumbered-reference`  | warning  | `\ref` to an equation without a number (fix: number it)            |
| `lint/unreferenced-equation` | info     | a labelled, numbered equation nothing refers to                    |
| `lint/undefined-symbol`      | info     | a symbol in displayed equations that the text never mentions       |
| `lint/symbol-notation`       | info     | `\vec{x}` and `\mathbf{x}`; `\epsilon` and `\varepsilon`           |
| `lint/subscript-font`        | info     | `x_{max}` where it is `x_{\mathrm{max}}` elsewhere (fix)           |
| `lint/symbol-redefined`      | info     | "$m$ denotes the mass", later "where $m$ is the number of samples" |
| `lint/test-statistic`        | info     | a p-value its _t_, _F_, χ², _r_ or _z_ doesn't give                |
| `lint/percentage-of`         | warning  | `12 of 40 (25\%)`                                                  |
| `lint/table-total`           | info     | a Total row, or a column of shares, that doesn't add up            |
| `lint/table-decimals`        | info     | 0.4 among 0.35, 0.28 and 0.61                                      |
| `lint/sample-size`           | info     | the abstract's sample size is nowhere in the text                  |
| `lint/grim`                  | info     | a mean that whole-number scores can't have                         |

A wrong p-value that moves the result across .05 is a warning.

How each stays certain:

- **Symbols** are compared without fonts, accents and indices. One counts
  as introduced by any inline formula, a single letter in the prose, a
  `\text{…}` in the display, the left side of a relation, an index, or
  the variable of `dx` or `\forall`. _e_, _i_, _d_, π, δ and Δ need no
  introduction.
- **Definitions** are only "denotes", "represents", "stands for" and
  "where … is the". Two conflict only if they share no word that matters.
- **p-values** are recomputed as statcheck does: both numbers may be
  rounded, and a one-tailed p is accepted if the document mentions such
  tests. Only the APA layout (`t(28) = 2.20, p = .036`) is read, across
  math and text. The distributions are about 100 lines of our own
  (`statistics.ts`), tested against standard tables.
- **Totals** far from the sum are taken for means or rates, and rounding
  is allowed for. A table with subtotals is skipped.
- **GRIM** holds only for whole-number data, so it runs only in a document
  that mentions a Likert or n-point scale.

Rules about numbers read `flat-text.ts`: the text as printed, with every
character's place in the source, so `1{,}200` is one number.

## Consequences

- A 2,000-line document analyses in about 28 ms (median, Node on the dev
  container; 17 ms before), inside the 50 ms budget (AGENTS §2). The tree
  is now listed once for all rules.
- There is still no way to switch a rule off (ADR 0026); style profiles
  will bring that.
- Not done, from #83: a notation table to insert, and units. From #61:
  numbers in the text against the tables, GRIMMER, and units. Those need a
  guess about what a number refers to, or a place in the interface. The
  model passes of both issues wait for the quality pipeline (#56).
