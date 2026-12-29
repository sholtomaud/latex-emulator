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

## Deferred follow-ups

- **OpenTimestamps** as a second proof, once a calendar is known to answer
  web pages (ADR 0060).
- **Zenodo's newer API**, when the deposit API is retired.

## For AGENTS.md

- §5: `src/provenance/` holds timestamps and Zenodo deposits (pure, tested)
  and its browser wiring (ADR 0060); `provenance-dialog/` is a version's
  proof and DOI.
- §14 step 5: a version can be timestamped and deposited on Zenodo for a DOI,
  both printed in the preprint footer (ADR 0060).
