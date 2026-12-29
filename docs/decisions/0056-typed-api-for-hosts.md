# 0056: A typed API for host pages, in the page or through an iframe

Status: accepted (December 2026). Part of #77. Builds on ADRs 0032, 0033 and 0053.

## Context

A host could set the files, hear edits and print. #77 asks for the rest of
what the app can do: read the document by its parts, edit it, check it and
add references, with types, events and a promise about versions, and the same
from a page on another origin. The app's assistant and agents already do
these things through one command layer (ADR 0053).

## Decision

### 1. The commands are methods

- `<latex-workbench>` has `getOutline`, `getNode`, `check`, `proposeEdit`,
  `applyEdit` and `addReference`. The first five are the shared commands,
  unchanged: the same schemas, refusals and checks after an edit. They are on
  the workbench because a check needs the editor and the preview.
- The commands that need only a document now say so (`DocumentHost`), which
  is what an embed can provide. The ones about comments, versions, DOI
  look-up and Zotero stay in the app: a host keeps its own versions, and the
  components send nothing anywhere.
- `addReference` is the embed's own. The app's `add_reference` takes a DOI
  and asks doi.org. A host has the entry already, so it gives BibTeX, and
  gets the changed `bibFiles` back in an event to save.
- The page is trusted with `edit`: it can set the whole text anyway.
- Failures reject with an `Error` with the command's stable `code`.

### 2. Suggestions without a review margin

A proposed edit is the app's tracked change (ADR 0035), marked in the editor
in the same way. The components have no Accept and Reject of their own. The
host lists suggestions, hears about them, and settles them, because where
that belongs and who may do it is the host's to say. They live as long as the
element; the host keeps the document.

### 3. Types from the schemas

`npm run embed:types` writes the methods into `src/embed/api.ts`, the
published declarations, from the schemas that check the arguments, with
their descriptions as comments. A unit test fails when they differ. What the
commands resolve to is written by hand in the same file.

### 4. An iframe

- `serveFrame(workbench, { hosts })` in the iframe's page, `connectFrame(
iframe, origin)` in the host's. The client is its own entry, so a host page
  doesn't load the editor.
- The windows only exchange a greeting, which holds the interface's version
  and nothing of the document. Everything else goes over a `MessagePort` that
  the host posts to the origin it named, and that the frame accepts only from
  its parent, at an origin in `hosts`. There is no default and no wildcard.
- Only the published methods, events and properties pass. A name that isn't
  in the lists in `frame-protocol.ts` is refused, so nothing inherited can be
  called.

### 5. Versions

`API_VERSION` is 1.2.0. An addition raises the minor number. Something to be
removed is marked `@deprecated` for at least one minor version and goes only
with a major one. A client and a frame of different major versions don't
connect.

## Consequences

- A command added for agents reaches hosts by adding its name to the embed's
  list; TypeScript then asks for the method, and a test for its place in the
  protocol.
- The package's editor now has the tracked-changes model, which is small and
  pure.
- `save`, `version` and `comment` events, which #77 lists, have nothing to
  report here: the host does those things itself.
- Not in this part: licence keys and the "Powered by" mark (waiting for #70),
  switching features off, a theme, and rendered HTML as a result.
