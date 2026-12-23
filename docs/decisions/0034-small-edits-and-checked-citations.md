# 0034: Small edits from the assistant, and citations that exist

Status: accepted (December 2026). Issues #133 and #134.

## Context

The assistant could only change the document through a code block with an
Insert button, so models answered with whole sections or pages even when a
word was wrong. They also cited works that don't exist: `\citep` with a
plausible key that is in neither the references library nor Zotero. The
author found out from a `[?]` in the preview, and the editor's warning
offered no repair.

## Decision

### 1. Edits are proposals

- **A tool, `document_edit`:** an exact quote, its replacement, the line
  when the quote occurs more than once, and a reason. The fixed
  instructions ask for the smallest change that does the job.
- **The author decides.** Each edit is a card in the chat showing the words
  that go and come, with Apply, Dismiss and Show in document; Apply all
  when several wait. Nothing changes before that, and one undo reverts an
  edit. The model is told what became of each edit with the next question.
- **An edit is applied only where its quoted text still stands.** Pending
  edits follow the author's typing the way comment anchors do
  (`shiftAnchor`). If the text itself has changed, the card says so. It is
  never moved to another copy of the same words: for a one-word edit, that
  would change the wrong sentence.
- **One way in.** Applying goes through `requestEdit` in
  `src/store/editor-bridge.ts`, where track changes (#55) can record it.
- The edit is kept with its tool result in the conversation, so pending
  edits survive a reload. Providers never see that record.
- **The reviewer (ADR 0025) doesn't get the tool.** It comments; it doesn't
  edit.
- **On a selection**, three one-click requests (Improve wording, Shorten,
  Other words) work with or without tools: a model without them answers
  with code blocks that replace the selection.

### 2. Citations are checked

- `CiteChecker` (`src/references/cite-check.ts`) looks for a key in the
  library, then in Zotero, searching for the key's author and year. A
  Zotero item matches when its own citation key, or the key we would give
  it (ADR 0008), is the one cited.
- **In the model's edits:** a new key found nowhere is refused, naming the
  closest real references, so the model corrects itself. If Zotero can't be
  searched, a key the library lacks is refused too. Keys already in the
  quoted text are the author's and aren't checked.
- **In suggested code blocks:** a note under the block says which keys are
  missing and offers the closest references, before anything is inserted.
  Insert isn't blocked: the author may be about to add the work.
- **When used,** a work that only Zotero has joins the library's `.bib`,
  under the key cited.
- **In the document:** an undefined citation's quick fixes offer the same
  repairs.
- **"Closest"** means the same author, and the year or a topic word too.
  The author alone would offer any of their works.
- A new tool, `references_search`, lets the model find what can be cited.

### 3. What is sent, and when

A lookup sends only the key's author and year. It goes to the paired
plugin on this computer, or to the zotero.org library if the author has
set that up; without either, nothing is sent. It happens when a reply
suggests a key the library lacks, when such a suggestion is used, and when
the author opens the quick fixes. Old conversations and moving the caret
never cause one.

`references_search` answers only where the author lets the assistant read
the document, like the other document tools.

## Consequences

- A checked key means the work is in the author's library, not that it
  supports the sentence. That is #57.
- A model without tools can't propose edits; it still gets the notes under
  its code blocks and the requests on a selection.
- Two edits to the same words: applying one makes the other stale.
- Refusing uncheckable keys means that without Zotero connected the model
  cites only from the library.
