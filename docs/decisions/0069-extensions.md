# 0069: Extensions run in a closed frame

Status: accepted (December 2026, #71).

## Context

#71 asks for an extension API: checkers, commands, side bar views, journal
packs, style profiles and AI tools from third parties and institutions, as Web
Components, from a manifest with declared permissions, versioned and updated
as the app is. Extensions see unpublished text, so where their code runs, and
what it can reach, comes first.

What an extension would add mostly exists as data or behind one interface:
packs (ADR 0047), style profiles (ADR 0071) and commands with permissions
(ADR 0053).

## Decision

### 1. Code runs in a sandboxed `srcdoc` frame

- `sandbox="allow-scripts"` without `allow-same-origin`: the frame's origin is
  its own, so it has no storage and can't touch the app's page.
- The frame's own policy is `default-src 'none'`, on top of the app's, which it
  inherits. No request is allowed. `frame-src 'self'` in the app's policy stops
  it navigating to another site; if it navigates at all, it is stopped.
- Scripts need a random nonce. The code can't learn it, so it can't start
  scripts in a frame inside its own.
- `RTCPeerConnection` is deleted before the code runs. No policy that Chromium
  has covers WebRTC, and it could carry text out.
- All it has is a `MessagePort`. The app checks everything that comes through.
- Where the browser has site isolation (Chrome and Edge on a computer), such a
  frame has a process of its own, so a loop there doesn't stop the app. A late
  answer ends the frame.

Tried in Chromium 159: fetch, pictures, storage, IndexedDB, the parent page,
`eval`, workers, nested frames, WebRTC and `window.open` are all refused, and
an e2e test keeps it so.

A worker was the alternative. It has no DOM, so no views, and the app's policy
allows none from a string.

### 2. The author agrees to what is listed

- `permissions` uses the command layer's own levels for the document and the
  Zotero library. They hold for every document while the extension is on.
- The app shows them in words before anything is added, and when an update asks
  for more.
- Extensions call the same commands as agents, checked in the same place, less
  the three that send something online.
- An extension that can read the document gives the assistant no tools unless
  the assistant may read that document too. Otherwise it would be a way round
  that permission.
- What it writes is a tracked change with its name. It isn't in the AI-use
  record (ADR 0040), unless a model's tool call was running: then the words may
  be the model's, and it is.

### 3. Data where data will do

Packs, styles and what a tool takes are in the manifest and are never run.
Titles in a pack are plain text, where the app's own packs have patterns: a
pattern from a stranger can hang the page.

### 4. Two ways in, one way to update each

- **With the app:** a folder in `extensions/` is built in. It is in the service
  worker's cache and changes only with a release, after the user's Reload
  (ADR 0021). An institution's copy of the app brings its own this way.
- **From a file:** the author adds a `.zip`. A newer file replaces it. The app
  never fetches one: that would need the app's policy to allow any host.

The interface has a version. One written for another major version is kept, but
stopped, and says so.

### 5. Two of the app's own moved onto it

- **TMLR's submission pack** is `extensions/tmlr`: data only.
- **The notation table** (ADR 0051) is a command. It is the app's own code, so
  it runs in the page; the manifest, permissions and answers are the same.
  Its button stays where it was.

## Consequences

- An extension can't use a web service. When one needs to, it will take a
  permission that names the hosts, and a request made by the app.
- The frame relies on the app's policy keeping `'unsafe-inline'` for scripts,
  since it inherits it. Dropping that (AGENTS.md §9) needs another way in.
- It isn't proof against a determined author: a request to the app's own site
  can still leave by navigating there, which that site's owner could read, and
  other side channels exist. The app says to add only extensions one trusts.
- Checks were made in Chromium. Firefox, Safari and Chrome on a phone have the
  same sandbox and policy, but may run the frame in the page's process, where a
  loop would hang the app.
- Extensions aren't in backups: a restore mustn't bring in code or a
  permission.
- There is no directory of extensions and no signature.
- In an organisation's own copy (ADR 0065) extensions are off, the app's own
  included, unless its policy says `"extensions": true`.
- The embeddable components (#77) have no extensions. Both use the same
  commands and the same rules for versions.
