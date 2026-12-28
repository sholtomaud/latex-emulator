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

Records are kept in their own IndexedDB database, `latex-emulator-career`, and
in backups.

## Consequences

- Nothing is sent anywhere.
- Every document shows under Drafting, including those that aren't papers.
- The reviewers' points are still not in workspace backups (they weren't
  before).
- A deadline is only seen when the view is open. The app has no server to send
  a reminder from.
