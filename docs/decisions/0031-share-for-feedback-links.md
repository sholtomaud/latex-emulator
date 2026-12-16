# 0031: Share for feedback, in a link

## Context

A paper gets better when someone else reads it, and most readers (a
supervisor, a co-author, a friend) don't write LaTeX and won't install
anything (#90). Overleaf and Google Docs solve this with a server that
holds the document. We have no backend (AGENTS §1), and documents stay on
the user's device (§9). A link is the one thing every reader can open.

## Decision

- **The document travels in the link's #fragment.** Browsers never send
  the fragment to a server, so sharing uploads nothing: GitHub Pages only
  sees a request for the app. "Share for feedback" in the Comments view
  makes `…/review#doc=1.<payload>` and copies it. The payload is JSON
  (the author's document id, its name, the source, and the `.bib` files its
  `\bibliography` lists, cut to the cited entries as in a project folder,
  ADR 0020), deflated with `CompressionStream('deflate-raw')` and
  base64url-encoded. The `1.` is a format version.
- **The reviewer's page is `/review`** (`review-page`). It starts no
  workspace and stores no document: it puts the source and `.bib` files
  in the stores the preview reads and shows the same `<latex-preview>` the
  author sees, read-only, with no editor. Selecting text in it starts a
  comment. The comments wait in the tab's `sessionStorage` (a reload keeps
  them) until "Send comments back" makes `…/#comments=1.<payload>` with the
  reviewer's name, and copies it. The name is a small preference kept in
  `localStorage`.
- **Comments are anchored by what the reviewer sees** (`quote-anchor.ts`).
  The reviewer selects rendered text, not source, so a comment carries its
  quote and how many copies of that quote come before it. The author's app
  folds both sides to letters and digits (accents and case dropped), reads
  the source without command names, `%` comments or key arguments (`\ref`,
  `\cite`, `\label`…), and takes that copy of the quote. Numbers LaTeX
  generates (sections, references, citations) aren't in the source, so a
  quote that doesn't match is tried again without digits. A quote that
  still isn't found is kept, on the first line, as "On “quote”: comment".
- **Opening a reply link adds the comments** as threads in the reviewer's
  name (a new `reviewer` author, ADR 0025), to the document the link names
  if it is in this browser, then shows the Comments view with a summary.
  The fragment is removed from the address bar once read. The author
  resolves a reviewer's thread; the reviewer, gone, can't.
- **Links are untrusted input** (AGENTS §9). Decoding never throws,
  inflating stops at 8 MB, every field is type-checked, and everything is
  shown with `textContent`. A damaged link says so.

## Consequences

- Sharing needs no account, no server and no upload, and works offline
  once the app is installed on both sides.
- Links are long: a few kilobytes for a short paper, tens for a long one.
  Browsers take far longer ones, but some mail and chat apps cut them, so
  past 8,000 characters the app says so. The comments come back by the
  same route, so the reviewer has to send a second link.
- The link is a copy: the reviewer sees the document as it was when it was
  shared, and anyone with the link can read it. That is said beside the
  button.
- Images aren't in the link (they would make it far too long), so figures
  show as missing on the reviewer's side. Later: an optional encrypted
  upload for long documents and figures, or sharing through the project
  folder.
