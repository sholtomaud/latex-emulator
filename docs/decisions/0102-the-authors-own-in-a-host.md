# 0102: What is the author's own, kept between sessions in a host

Status: accepted (January 2027). #290. Changes §1 of ADR 0101.

## Context

In another app (ADR 0101) the host keeps the paper, and the app stored nothing
but preferences. So chats, style profiles, extensions and what agents may do
started afresh with every visit. They are the author's, not the paper's.

## Decision

- **They stay in the browser**, in IndexedDB databases under the host's name
  (`<name>:latex-emulator-…`). The published app on the same origin has its
  own, so two versions of the app never open the same one.
- **Only those listed** in `src/hosted/hosted-name.ts` can be opened: the
  chats, what the author told the assistant (ADR 0099), styles, extensions and
  agents. Every other store finds no IndexedDB and keeps to memory, as before,
  so a store added later can't keep a copy of the paper by accident. Secrets are
  still never kept, and a RAM-only tab still keeps nothing.
- **Chats don't go to the host with the paper.** A host may pass a paper on, and
  the author wouldn't expect their chats in it; the app leaves them out of
  backups and project folders for the same reason. Handing them over could be
  added later, but a chat that was passed on can't be taken back.
- **They are kept by the host's `id` for the paper.** A paper whose workspace
  has another id, because the host copied it, takes the new one, and so do the
  documents beside it. Otherwise a copy would share the chats, and an agent
  allowed to edit one would be allowed to edit both.
- **Opening another paper forgets nothing.** A document that goes from the list
  is only forgotten when the author deletes it (`onDeleted`).

## Consequences

- Chats don't follow a paper to another browser or computer.
- A host that gives every paper the same `id` mixes their chats and
  permissions. `docs/embedding.md` and the types say so.
- The app isn't told when a host deletes a paper, so its chats stay until the
  author clears them or the site's data.
- A chat may quote the paper, so the browser can hold parts of its text.
- Check-ins, the paragraphs already reviewed and the author's CV still last only
  as long as the page.
