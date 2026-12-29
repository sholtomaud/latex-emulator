# 0060: Trusted timestamps and Zenodo deposits

## Context

A version's SHA-256 is on its preprint (ADR 0006), but nothing outside the
app says when that text existed, and a preprint can't be cited without a DOI
(#65). The app has no server, so whatever it asks must answer a web page
(CORS).

## Decision

**Timestamps are RFC 3161**, from Sigstore's public authority,
`timestamp.sigstore.dev`.

- RFC 3161 was chosen over OpenTimestamps. Its answer comes at once, holds
  the time itself, and is checked with openssl. OpenTimestamps takes hours
  to reach a Bitcoin block, needs a second visit to complete the proof, and
  its main calendars have been reported to refuse web pages.
- Sigstore's authority was chosen because it answers any web page, which its
  maintainers call necessary for a public API
  (sigstore/timestamp-authority issue 1549). It is not a qualified (eIDAS)
  authority.
- Only the version's SHA-256 and a random number are sent.
- The app checks that the answer is for this hash and this request. It does
  not check the signature. **Download the evidence** gives the exact `.tex`,
  the `.tsr`, the authority's certificates and the openssl commands, so
  anyone can check it without the app.
- **Timestamp every version I save** is off until ticked.

**Zenodo** is reached with the author's own token through its deposit API.

- The steps are separate: a draft with its DOI reserved, then the PDF, then
  publishing. The browser's print engine makes the PDF and the app never
  sees it, so the author saves it, with the reserved DOI in its footer, and
  adds it to the draft.
- Publishing can't be undone, so its button works only after a box is ticked.
- A draft holds the exact `.tex`, the cited part of its `.bib` files, its
  timestamp, and the project as a zip when it has figures. The `.bib` files
  and figures are as they are now: versions keep only the source.
- The next version continues the last published deposit, so the paper keeps
  one concept DOI.
- The token goes to Zenodo's own origin only, whatever address an answer
  gives, and is kept as other secrets are (ADR 0024).
- A Zenodo Sandbox deposit's DOI isn't real, so it isn't printed.
- **Download the files** gives the same files, to upload by hand when Zenodo
  can't be reached.

**Records** are kept per document in their own IndexedDB database,
`latex-emulator-provenance`, and in backups.

**The preprint footer** gains a second line: the DOI at the left, the time
of the timestamp at the right.

The CSP's `connect-src` gains `timestamp.sigstore.dev`, `zenodo.org` and
`sandbox.zenodo.org`.

## Consequences

- Neither service has been tried live: the development sessions can't reach
  them. The tests use a reply made by openssl and a stand-in for Zenodo
  written from its documentation. Zenodo's own statement on CORS covers
  everything under `/api`, but is from 2020.
- Zenodo calls the deposit API "legacy" and means to replace it. All of it is
  in `src/provenance/zenodo.ts`.
- The signatures are not post-quantum (#104).
