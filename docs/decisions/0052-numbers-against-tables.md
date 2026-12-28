# 0052: Numbers against tables, GRIMMER, and the model's part

Status: accepted (December 2026, #61).

## Context

ADR 0041 checks numbers inside one sentence, one result or one table. #61
also asks that numbers quoted in the text match the tables, for GRIMMER,
for consistent units, and for a model pass over what rules can't parse.
What a number in a sentence refers to is a guess, which ADR 0041 put off.

## Decision

**`lint/table-mismatch`** (warning) reads only sentences that refer to
exactly one labelled `table`. A number that is in that table, rounded or as
a percentage, is right. Another is reported only when

- the sentence names one cell, by the words of its row and its column (the
  row is enough in a table with one column of numbers), and has one number; or
- it is a slip of the pen from a number in a row the sentence names: two
  neighbouring digits swapped, or one digit different.

A sentence with a word such as "higher", "average" or "between" is skipped:
its numbers may be worked out from the table. A right number followed by a
unit other than the one in its column's heading is reported too, which
covers units between the text and the tables; units within the text are ADR 0051's.

**`lint/grimmer`** (info) is GRIM's idea for the standard deviation: the
squares of whole numbers add up to a whole number, odd exactly when their
sum is. Like GRIM it runs only in documents that mention rating scales. We
accept a deviation if it is possible with either divisor, _n_ − 1 or _n_,
and stop at _n_ = 1000. A test runs every set of four scores from 1 to 5.

**The model's part** is a check in the pipeline (ADR 0050). Every passage
with numbers is sent with what the rules found in it and the tables it
refers to. The model may only comment, never replace: the author has the
data and it doesn't.

## Consequences

- A wrong number in a sentence that names no cell, or that compares, is
  left to the model.
- Models make mistakes in arithmetic too. Their findings are comments that
  must show the sum, so the author can check it.
- Results aren't recomputed from data files: that needs Python in the
  browser (#94).
