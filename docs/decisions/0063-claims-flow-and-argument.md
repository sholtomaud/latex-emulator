# 0063: Checking claims, and what a check reads

Status: accepted (December 2026, #58).

## Context

The model checks (ADR 0050) look at one passage at a time and leave only
findings. A reviewer's most common complaints need more: a claim that nothing
supports, wording stronger than the evidence, and an abstract that promises
what the paper never shows. To judge the abstract, a check has to know what
the rest of the paper says, and sending the whole paper with every question
is slow, costly and too long for a small local model.

## Decision

- **A check may keep a reading** (`src/quality/readings.ts`): besides its
  findings, its answer holds something about each passage. Later checks in
  the same run get it, and the author sees it. So the paper is read once, a
  passage at a time, and a check of the whole works from what was read.
- **Claims** lists what each paragraph claims, with a kind (your result,
  others' finding, background fact, speculation) and what it rests on
  (cited, shown in the paper, hedged, nothing). It reports unsupported facts
  and overclaiming. A softer wording is a suggested change; a missing
  source is a comment, and the model may never name one.
- **The abstract and the conclusion** are checked last, against the list of
  claims found in the rest of the paper.
- **A reading is checked too.** A claim must be the paragraph's own words,
  its kind and support must be known ones, and "cited" is changed to
  "nothing" when the paragraph cites nothing.
- **Each check starts from the text as it is then**, not as it was when the
  run began: an earlier check may have edited it. Checks that suggest
  wording run first.
- **The author chooses the checks** ("What to check"), since each asks about
  every paragraph again. The choice is a preference of the browser; a check
  switched off keeps what it knew.
- **Readings are kept per document** in their own IndexedDB database, since
  they quote the text. They go when the document is deleted, and are left
  out of backups: checking again makes them again.
- **Quotes may differ from the source in white space**: models copy a line
  break as a space.

## Consequences

- The abstract is only as well checked as the body's claims were found. The
  model is told that the list may miss some, and each comment is the
  author's to judge.
- An edit to the body's claims sends the abstract and the conclusion again.
- Whether a cited source agrees is still the citation checker's question
  (ADR 0039).
- A claim list isn't a proof that every claim was found.
