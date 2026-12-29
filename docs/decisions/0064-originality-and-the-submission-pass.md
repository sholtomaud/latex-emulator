# 0064: The originality check and the submission pass

Status: accepted (December 2026, #111).

## Context

### Originality

Journals run each submission through a similarity service before a person
reads it. Authors want to know first: words taken from a source and not
quoted, or quoted and not cited. The services (Crossref Similarity Check,
Turnitin) work under an institution's contract, compare with texts we can't
reach, and need the manuscript uploaded.

### The pass

Before submitting, an author has one wish, “clean up section 3 and check
we’re safe to submit”, and a dozen buttons. A tool that rewrites the paper
in answer would be fast and couldn't be trusted.

## Decision

### Originality

- **The comparison runs on this device** (`src/quality/originality/`), with
  what the author already has: the index of their papers (ADR 0057), with
  full text where Zotero has it; abstracts in their library; and the papers
  the related-work radar found (ADR 0058).
- **OpenAlex gets DOIs only**, of cited works we have no text or abstract
  for. The manuscript is never sent, and neither is a sentence of it.
- **A finding is at least ten words** in the same order, four of them
  carrying meaning. Up to two words may be changed, added or missing
  between stretches of five. Shorter runs are how people write.
- **What matters is how it is used.** Quoted and cited: no finding. Quoted
  only: cite it. Cited only: add quotation marks or reword. Neither: both.
- **Findings are comments** that start with "Originality". They go when the
  passage is put right. One the author resolved isn't raised again.
- **No percentage.** A similarity score says nothing about whether a shared
  passage is a problem, and ours would be mistaken for the journal's.

### The submission pass

- **One instruction, six areas** (`src/quality/pass/`): grammar and tense,
  formatting, originality, references, notation and numbers, claims and
  argument. The model reads the instruction with the sections' titles and
  can only choose from the areas and the sections. What it chose is shown.
  Without an instruction or a model, everything that can run runs.
- **It runs the checks we have**, not a second set. Two are new: Grammar, a
  model check like the others, and the references' DOIs.
- **When every area is asked for, a named section limits the wording only.**
  Whether a paper is safe to submit is about all of it.
- **Nothing is final.** Edits to the text are tracked changes, which each
  area's line lists to accept, reject or ask about, one by one or together.
- **A wrong DOI is corrected in the library by a button**, because changes
  are tracked in the `.tex` only. It is offered only when Crossref has one
  work of the same title and year. A DOI that doesn't answer is reported as
  unchecked, not as wrong.
- **One work under two keys** is matched by DOI, or by title, author and
  year when one entry has no DOI. The key cited most stays. The spare entry
  is left in the library; other documents may cite it.
- **Too wide is measured, not guessed**: the document is laid out in a hidden
  preview at full size, and what passes the text's right edge by more than
  a pixel is listed.
- **The last line says what is left to do**, and how many areas weren't
  checked. It never says that a paper is ready.

## Consequences

- It finds only what is shared with texts the app has. The status line says
  how many there were, and how many with their full text. A clean result
  doesn't mean that a journal's service will find nothing.
- A paraphrase that keeps the ideas and changes the words isn't found.
- An institution's similarity service can be connected later, one vendor at
  a time, with its agreement and a click by the author for each upload.
- The pass is as good as its checks. With a mocked model we test what is done
  with the answers, not how good a model's answers are.
- The page is measured as our preview sets it. LaTeX may break a line that
  the browser doesn't, or the other way round.
