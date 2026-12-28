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

## Deferred follow-ups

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
