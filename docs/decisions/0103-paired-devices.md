# 0103: Paired devices

Status: accepted (January 2027). #301, with the history of #296 and the
merging of #297. Changes AGENTS.md §1 ("no backend") for one thing: two
paired devices need a small relay to find each other.

## Context

The maintainer wants to edit the same documents on a phone and a laptop,
without an account and without a library. Cloud drives come later (#299, #300)
and must be able to use the same history, so how devices connect is kept apart
from how their documents merge.

## Decision

### History and merging (pure, `src/sync/`)

- **A document has revisions**, each named by the SHA-256 of its content and of
  the revisions it follows. So a device can tell "you are behind" from "we both
  changed it", and any two devices that make the same merge get the same
  revision. Nothing in this depends on WebRTC: a drive can carry the same
  revisions.
- **Only what a merge can need keeps its text**: the latest revision, and the
  last one each device is known to have. Older ones keep their place alone.
- **Merging is three-way, by words**, from the last revision both had. If the
  result has syntax errors that neither side had, it is done again by whole
  lines.
- **A clash loses nothing.** Where both changed the same words, the later
  edit's text stands and the other's is a tracked change (ADR 0035): Reject
  brings it back. An earlier suggestion under a clash is kept as a comment.
- **Deleting is always said, never inferred.** A document missing from storage
  that can't be read must not disappear from the other device. A document
  deleted on one and edited on the other stays.
- A merge in the open document is an edit in the editor, so the caret stays and
  typing meanwhile isn't lost.

It follows the text, name, tracked changes, comments, images, saved versions
and their labels, and the `.bib` files.

### Pairing and connecting

- **A QR code holds a link**: the app's address and a random 256-bit secret after
  the `#`, which browsers don't send. The app removes it from the address at
  once. A code pairs one device, within 10 minutes.
- **The link's own secret** comes from the code's secret and an ECDH exchange
  (P-256). A photo of a used code doesn't open what follows. Someone who breaks
  ECDH later still lacks the code's secret, which never went over the network.
- **The devices talk directly** over a WebRTC data channel. Every message is
  also sealed with AES-256-GCM under the link's secret, so the connection isn't
  trusted for it.
- **The relay** (`relay/worker.ts`, rules in `src/sync/room.ts`) passes the few
  sealed messages that arrange a connection. It stores and logs nothing, holds
  two devices to a room, limits their messages, and answers only the app's
  origin. It is written for Cloudflare Durable Objects, which can sleep between
  messages. In January 2027
  [the free plan](https://developers.cloudflare.com/durable-objects/platform/pricing/)
  allowed 100,000 requests a day, 20 messages counting as one.
- **One tab syncs**, by a Web Lock; another takes over when it closes.
- **Off** in private copies (ADR 0065), RAM-only tabs and hosts (ADR 0101), and
  on any site without a relay. `src/sync/relay-address.ts` names the relay for
  each site, so a copy of the app elsewhere needs its own. The relay's host is
  in `connect-src` too, and a test keeps the three places in step.
- **Cloudflare deploys the relay** from `main`, by its GitHub app, with `relay`
  as the root directory.

### Written here rather than added

The QR code maker, the diff and the merge. Scanning is left to the phone's
camera app. The pairing link can also be pasted.

## Consequences

- **Both devices must have the app open at the same time.** Changes wait until
  then.
- **Some networks block direct connections.** The panel says so. Passing the
  sealed text through the relay would fix it, at a running cost, and isn't done.
- A STUN server (Cloudflare's) and the relay see IP addresses. Each device sees
  the other's.
- It sends after a pause of a second. It isn't letter-by-letter co-editing.
- Chats, the AI-use record, provenance, settings and keys stay on each device.
- In a `.bib` file, which has no tracked changes, a clash in the same words
  keeps the later edit only.
- Removing a device stops the exchange. What it already has stays on it.
- A backup doesn't hold the pairing. A restored browser is paired again.
- On an iPhone the camera opens Safari, whose storage may be apart from the app
  on the Home Screen: paste the link there instead. Not checked on a device.
- The address is part of the browser's storage. Moving the app to its own
  domain (#295) means pairing again.
