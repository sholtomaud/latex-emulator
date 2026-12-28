# 0058: The related-work radar

Status: accepted (December 2026, #76).

## Context

Authors fear having missed prior work, and reviewers punish it. An overlap
has two meanings, though: "this has been said already", or "this repeats a
study on purpose". The second is worth publishing. The search of ADR 0057
answers a question; here the document is the question.

## Decision

- **Off until asked, for each document.** "Look now" looks once. "Keep
  looking as I write" looks at once, and again when the title, abstract,
  headings or claims have changed, after a minute's pause and at most every
  ten minutes.
- **The indexes get search words, never the document.** Without a model they
  are the title's keywords and the abstract's commonest words. With one, it
  words the searches, told to reveal nothing of the draft; whatever it
  answers is cut to at most eight keywords. The panel shows the searches it
  sent.
- **The model compares** up to 16 papers with the draft's title, abstract
  and claims, but only for a document the author lets the assistant read.
  Otherwise the papers are listed as close "by their words", with no verdict.
- **"Said already" needs proof.** It counts only with a sentence that really
  is in the paper's abstract (as in ADR 0039), and is shown with it.
  Otherwise the paper is only "close".
- **The author says what the paper is:** new work, a replication or an
  extension; a document that says so itself starts as a replication. The
  same finding then reads "Much the same has been said" or "Reports what you
  repeat".
- **For a repeated study,** the panel looks up data and code: what
  DataCite's records relate to the study's DOI, and repositories its
  abstract links to. It offers a sentence that frames the paper as a direct
  or conceptual replication or an extension, in standard LaTeX, for the
  author to complete, and explains Registered Reports.
- **People** are the authors of the close papers of the last two years, with
  only what those papers' public records say: name, ORCID, institution. Of a
  long author list, the first and last. No contact details are looked up.
- The document's own preprint (same title, a shared author) is left out.

## Consequences

- An overlap is judged from abstracts. "Nothing close to it found" is not
  proof of novelty.
- Not checked live: OpenAlex and Semantic Scholar (as in ADR 0057) and
  DataCite's search, which the development sandbox can't reach. DataCite's
  host was in the CSP already.
- The daily feed of #80 can later be asked before the live indexes.
