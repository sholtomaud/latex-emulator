# 0050: The quality pipeline

Status: accepted (December 2026, #56).

## Context

The app has many checkers: syntax, 19 lint rules, spelling, references, the
reviewing agent (ADR 0025) and the citation checker (ADR 0039). Each shows
its findings its own way, nothing says how ready a section is, fixes are
applied one at a time without looking at what they do, and a new
model-backed check has to be written from nothing.

## Decision

- **One shape of finding** (`src/quality/readiness.ts`): a kind, a source
  range, the text it is about, a message and an optional fix. Diagnostics,
  open comment threads and changes waiting to be accepted all become one.
  The checkers keep their own formats; editor markers and comment threads
  stay as they are.
- **Readiness per section.** The language worker cuts the document at its
  top-level headings (`\chapter` if there are any, else `\section`). An
  error makes a section "Not ready"; a warning, an open comment or a
  pending change makes it "Nearly ready"; suggestions alone don't hold it
  back. Shown at the top of the Comments view with a shape and words as
  well as a colour.
- **Fixes are checked** (`repair.ts`). "Fix simple problems" applies the
  fixes lint rules offer without a choice, analyses the result, and leaves
  out any fix after which some rule reports more than before. It repeats
  while fixes uncover others, at most five rounds, in the language worker,
  and is one undo step. Spelling and syntax fixes guess, so they stay
  one click each.
- **A model check is a small file** in `src/quality/checks/`: fixed
  instructions and a function giving its tasks. `model-checks.ts` does the
  rest: on request, one task at a time, for a document the assistant may
  read.
- **Nothing a model says is taken on trust.** Its quote must be in the
  text exactly once. Its edit may not change citations, references,
  formulas, environments or numbers, and is analysed: one that brings any
  new finding, a spelling included, is refused. What fails goes back to the
  model once with the reason, then is dropped and counted.
- **What holds** is a suggested change (ADR 0035), recorded in the AI-use
  record (ADR 0040), or a comment when there is no edit. A check resolves
  its own comments once it no longer raises them.
- **A passage is asked about again only when it changed.** As for the
  citation checker, only SHA-256 hashes are kept, in the reviewer's
  database.
- **The first check is Clarity**: sentences a reader has to read twice.

## Consequences

- A new check needs instructions, tasks and tests, no interface.
- The rules can confirm that an edit breaks nothing; they can't confirm
  that it reads better. That stays with the author, who accepts it.
- Without the language worker there is no readiness, and a model's edit is
  only offered in a comment.
- The reviewing agent and the citation checker keep their own runs, since
  they use tools and sources; their comments count towards readiness.
- "Ready" means that no checker objects, not that the text is good.
