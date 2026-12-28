# 0051: Units, a notation table, and the model's part

Status: accepted (December 2026, #83).

## Context

ADR 0041 left three things of #83 open: units, a table of notation, and a
model pass that explains suspect cases. The rule there still holds: say
nothing rather than guess.

## Decision

**Units** (`src/latex/lint/units.ts`) are read after a number, from the text
as printed, so `$5\,\mathrm{m\,s^{-1}}$` and `5~m/s` are both quantities.
The units are the SI brochure's with their usual prefixes, and the
abbreviations people write instead (sec, hr, msec, Kg). Four rules, all info:

| Code                 | Reports                                                 |
| -------------------- | ------------------------------------------------------- |
| `lint/unit-spacing`  | `5kg` (fix: `5\,kg`)                                    |
| `lint/unit-notation` | ms, later msec (fix); m/s, later m s⁻¹                  |
| `lint/unit-font`     | `$5 kg$` where kg is upright elsewhere (fix)            |
| `lint/symbol-unit`   | T = 300 K, later T = 5 s: one symbol for two quantities |

- Without a space, only units nothing else looks like are read: "5m" may be
  five million, "3D" isn't days. The ampere is left out, because of "a".
- M and N are never compared: they are a mean and a count, of anything.
- siunitx's commands aren't supported by the emulator, so they aren't read.

**The notation table** is ordinary LaTeX (a `table` with a `tabular`), put
before the first section by a button in Readiness. A row is a symbol the
text defines ("$m$ denotes …", "where $m$ is the …", "let $m$ be the …",
"the mass $m$"), with its unit if one follows. Comment lines mark where it
begins and ends, so the button later updates it: rows already there are the
author's and are kept, new symbols are added. Symbols in equations that the
text never explains are listed in a comment, not given a made-up meaning.

**The model's part** is a check in the pipeline (ADR 0050). Each passage
with a suspect symbol is sent with what the rule found and up to five other
passages that use the symbol. The model says which would mislead a reader,
and why. Its edits may change formulas, unlike Clarity's, but still may
not bring any new finding.

## Consequences

- Greek and accented symbols aren't compared by unit.
- A row whose symbol has left the text stays until the author deletes it.
- A definition with a command or a formula inside it isn't in the table.
