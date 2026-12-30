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

### 6. Zettels drafted for a whole library

A job in the Zettels view asks a model for up to three drafts on each work, from
the abstract, the reader's marks and the notes under it.

- **Only the local server** (Assistant setup's llama.cpp address), whatever the
  chat uses. A library's notes and thousands of requests don't go to a company.
- **First what it would do:** how many works, how many requests. Then a try on
  three works that saves nothing. Then the run.
- **Into the inbox only,** linked to the work and tagged `zk/llm`. `zk/inbox`
  already says "a draft", so there is no `zk/draft` as well. `zk/llm` stays once
  accepted.
- **A draft must quote the words it rests on,** and the app looks for them in
  what the model was given. Without them it is dropped. That catches an invented
  source, not a wrong reading, so the author still reads each one.
- **One work at a time,** with a second between. What the model reads is cut to
  14,000 characters, for an 8K context.
- **Each work once.** The app keeps the works it has an answer for. A work with a
  `zk/llm` zettel counts too, so another browser knows. A rejected draft isn't
  made again. A work with nothing to read is looked at again next time.
- **It can be stopped and gone on with.** It gives up after three failures in a
  row, or at once when Zotero doesn't answer. It runs in one tab at a time, and
  only while that tab is open.

Notes tagged `added-by-ai` aren't read: a model's words are no evidence for
another's. The works' full text isn't read yet.

## Consequences

- A connection made before the plugin could write notes can't accept or reject.
  The app says to connect again.
- An older plugin doesn't know `zettels/list`; the app says to update it.
- The links aren't in backups yet. Until then they are lost with the browser's
  storage.
- An agent's zettel loses `zk/inbox` once accepted, so its text counts as the
  author's from then on.
- New zettels are still written in Zotero, or by the assistant.
- The drafts depend on the model. The try is there so the author sees how good
  they are before there are hundreds.
