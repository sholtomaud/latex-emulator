# 0062: Career records

## Context

A researcher has several papers at once, each with a journal, a round of
review and a deadline, usually tracked in a spreadsheet (#84). The app knows
each paper's versions and its reviewers' points (ADR 0044), but not where the
paper is.

## Decision

**A Career view** joins the side bar. Its first part is **Submissions**: every
document, grouped by whose move it is, with deadlines first.

- **A paper's record is what happened to it**: each journal, and there each
  step (submitted, under review, revise, revision sent, accepted, published,
  rejected, withdrawn) with its day and the version sent. Where the paper is
  now follows from the last step. Only steps that can follow are offered, and
  the last one can be taken back.
- **The author writes it down.** Journals' systems have no common way to ask,
  and reading email is out of scope.
- **The record outlives the document**, and papers written elsewhere can be
  added, because it is a record of the author's work, not of a file.
- Recording a submission marks the version sent as "submitted" if it has no
  label, since the revision pack compares with that version.
- **Where next** is the author's own list, then the journals the paper cites
  most, without those it has been to. That needs no model and no network.

**Reviewers' points are kept by review round**, each with who answers it. They
stay in the revision pack, which the Career view opens; the letter answers the
round shown.

**CV and bios** (#85, without ORCID) come from a profile the author fills in
once and from their works in the references library, found by last name and
first initial. Works that aren't theirs are unticked once.

- **The CV is an ordinary LaTeX document** in the app, and the author's to
  edit. Only its publications sit between two comment lines, and "Update the
  publications" rewrites what is between them, as one undo step. A new CV
  never replaces an old one.
- Its references are written out rather than cited, because standard BibTeX
  styles can't group works by kind or put one author in bold.
- A paper accepted in the Career view is listed as in press until the
  library has it. A version deposited on Zenodo is listed once it is added to
  the references (ADR 0060).
- **NIH and NSF** both use the common form, and take only a PDF made and
  certified in SciENcv (NIH since 25 January 2026, NOT-OD-26-018). So the app
  makes text under the form's headings to paste there, and no PDF of its own.
- **Short bios** are put together from the profile without a model.
- **ORCID** is left out: writing to a record needs its member API.

**The communication kit** (#86) is what makes a paper known: a plain-language
summary, a news piece, posts for four platforms, a thread, a visual abstract,
a promotion plan, two outreach emails and a talk.

- **The assistant drafts, the author edits and sends.** The app never posts.
  Bluesky and X have a page that opens with a text filled in, which the author
  can follow; the others get Copy. Every piece can also be written without a
  model.
- **What the model can get wrong is pointed out**: numbers of two digits or
  more that aren't in the paper, and places left for the author. It is told to
  leave quotes, names and addresses of people, and amounts of money to the
  author, and to mark any outlet it names as one to check.
- **The app puts in the link**, not the model: the article's DOI, else the last
  published deposit's (ADR 0060), else the archived copy (ADR 0061).
- **Drafting again keeps the text it replaces**, one step back.
- The visual abstract becomes a one-page document in the app, with the paper's
  first figure. The talk's slides are a Beamer `.tex` to download, since the
  preview doesn't set Beamer.

Records are kept in their own IndexedDB database, `latex-emulator-career`, and
in backups.

## Consequences

- Nothing is sent anywhere, except the document and the author's notes to the
  assistant's model when they press Draft, for a document it may read
  ([communication-kit.md](../outbound/communication-kit.md)).
- A wrong claim with no number in it isn't caught. The author has to read the
  drafts.
- Mentions after release aren't tracked.
- The profile (name, email, career history) is in workspace backups.
- Someone else with the same last name and initial is listed until unticked.
- Every document shows under Drafting, including those that aren't papers.
- The reviewers' points are still not in workspace backups (they weren't
  before).
- A deadline is only seen when the view is open. The app has no server to send
  a reminder from.
