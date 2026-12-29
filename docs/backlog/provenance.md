# Provenance

Open work on the AI-use record, timestamps, archives. How these files work: [backlog.md](../backlog.md).

## In progress

- **The AI-use record** (#66, ADR 0040): done. Follow-ups: count the
  questions asked and the reviewer's comments, which put no text in the
  document; other publishers' wording; changes from agents working through
  the command layer (#92); and marking the assistant's text in the editor.
- **Timestamps and Zenodo** (#65, ADR 0060): built. To check live, with a
  Zenodo Sandbox token first: that `timestamp.sigstore.dev` and Zenodo's
  deposit API answer the deployed site, and that a new version of a deposit
  starts and publishes.
- **Internet Archive** (#75, ADR 0061): built. To check live: that
  `archive.org`'s availability, metadata and reference-checker addresses
  answer the deployed site, and that its upload page still fills itself in.
- **Submissions** (#84, ADR 0062): built.
- **CV and bios** (#85, ADR 0062): built. Still to do for #85: adding works to
  the author's ORCID record, which needs ORCID's member API.
- **Communication kit** (#86, ADR 0062): built. To check with a real model:
  how good the drafts are, and that Bluesky's and X's pages still open with
  the text filled in.

## Deferred follow-ups

- **Reviewers' points in workspace backups**, which leave them out (ADR 0044).
- **Deadline reminders**: a calendar file (`.ics`) for each deadline, or a
  mark on the Career icon.
- **Mentions of a paper after release** (#86), from a public source such as
  Crossref Event Data or Altmetric, once one is chosen.
- **Slides in the preview**: Beamer as a class of the emulator.
- **Next journals from a model**, given the paper's audience (#81).
- **A dead-link check that doesn't depend on a research service**, through
  the Zotero plugin or another program on the user's computer (ADR 0061).
- **Copies in the printed reference list**: styles ignore `archiveurl`, so
  readers of the paper don't see them. A note in the entry would show them.
- **`%` in `\url{…}`**: the parser takes it as a comment, so the rest of the
  line is lost, while LaTeX prints it. Belongs to the parser's lane.
- **OpenTimestamps** as a second proof, once a calendar is known to answer
  web pages (ADR 0060).
- **Zenodo's newer API**, when the deposit API is retired.

## For AGENTS.md

- §5: `src/provenance/` holds timestamps and Zenodo deposits (pure, tested)
  and its browser wiring (ADR 0060); `provenance-dialog/` is a version's
  proof and DOI.
- §5: `src/archive/` looks up copies of cited links at the Internet Archive and
  prepares a version's item there (pure, tested), and its browser wiring
  (ADR 0061); `cited-links/` is the list in References.
- §14 step 5: a version can be timestamped and deposited on Zenodo for a DOI,
  both printed in the preprint footer (ADR 0060).
- §14 step 6: cited web links are checked for archived copies, which are kept
  in their entries; a version can be a public Internet Archive item (ADR 0061).
- §5: `src/career/` holds where each paper is (pure, tested) and its browser
  wiring; `submissions-panel/` is the Career view, `submission-dialog/` one
  paper; `src/store/dialog-requests.ts` opens a dialog held elsewhere
  (ADR 0062). The side bar's views gain Career.
- §14: a Career view records each paper's submissions, deadlines and next
  journals, and the revision pack keeps the reviewers' points by round
  (ADR 0062).
- §5: `src/career/` also holds the author's profile, their works in the
  library, and the CV, bios and biosketch text; `cv-dialog/` makes them
  (ADR 0062).
- §5: `src/outreach/` drafts a paper's communication kit and makes its visual
  abstract and slides (pure, tested), and its browser wiring;
  `outreach-dialog/` is the kit (ADR 0062).
- §14: a communication kit in the Career view: drafts the author edits and
  posts themselves (ADR 0062).
