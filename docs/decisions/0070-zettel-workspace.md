# 0070: Zettels beside the text

Status: accepted (December 2026, #64).

## Context

The author's Zettelkasten is in Zotero (ADR 0024). Agents and the reviewer can
read and add to it; the author, in the app, could not see it. #64 asks for a
view to browse, search and link notes, a link from a paragraph to the zettels it
draws on, dragging a zettel into the text as a cited paragraph, a graph around
the current section, and a way through the agents' inbox.

## Decision

### 1. Zotero keeps the zettels

The Zettels view shows what Zotero has and keeps no copy. The plugin gives every
zettel, with its text, links and sources, in one answer (`zettels/list`, plugin
0.6.0), so search and the graph need no more requests. The author's changes go
through the tools agents use. The view changes only after Zotero agrees.

### 2. The inbox: accept, or the trash

Accepting takes the `zk/inbox` tag off. Rejecting (`zettels/reject`) moves the
note to Zotero's trash, where it can be restored. It works only on a note that
has the tag, and, like the author's other clicks (ADR 0024 §8), is never offered
to an agent.

### 3. A paragraph's zettels are the app's, not the document's

- The document stays plain LaTeX: a link is never written into it.
- A link holds the note's key and its paragraph's place and words. It follows
  edits as comments do (ADR 0025), but always covers the whole paragraph, so
  text added at its end is inside.
- When the paragraph goes, the link is listed apart and comes back if its words
  do.
- They are in an IndexedDB database of their own, one record per document.

### 4. A zettel in the text

Dragged, or by its button, it becomes a paragraph after the one pointed at: its
claim as the first sentence, its text converted as a paste is (ADR 0030), and a
citation of its sources. `\citep` where natbib is loaded, else `\cite`. Works it
cites are added to the references as a suggestion's are (ADR 0034).

One that still has `zk/inbox` or `zk/llm` was written by a model. Its paragraph
goes in the record of AI use (ADR 0040), as from a model that isn't known, and
is a suggestion while changes are tracked.

### 5. The graph

It starts from the zettels linked to the section's paragraphs and those drawing
on a work the section cites, so it shows something before any link is made. It
adds their neighbours, by a link or by place in the sequence, up to 24 notes.
The layout is our own (about 60 lines) and always the same for the same notes.

## Consequences

- A connection made before the plugin could write notes can't accept or reject.
  The app says to connect again.
- An older plugin doesn't know `zettels/list`; the app says to update it.
- The links aren't in backups yet. Until then they are lost with the browser's
  storage.
- An agent's zettel loses `zk/inbox` once accepted, so its text counts as the
  author's from then on.
- New zettels are still written in Zotero, or by the assistant.
