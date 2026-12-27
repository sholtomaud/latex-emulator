# 0040: The AI-use record and disclosure statement

Status: accepted (December 2026). Issue #66.

## Context

Journals and universities ask authors to say which AI tools wrote or revised
their text, and authors have only their memory to go by. The app knows: the
assistant's text enters the document through its own buttons (ADR 0023,
0034) and suggestions (ADR 0036).

## Decision

### 1. What is recorded

- A **block** for each time the assistant's text is accepted: Insert, an
  applied edit, and an accepted inline suggestion. Each keeps the time, the
  provider and model, the text, what it replaced, and where it still is.
- **Copied text too.** Copying from the chat would otherwise leave no
  record. A paste sharing 40 characters or more with a reply in the open
  chat is a block, for the parts it shares. Text that was already in the
  document, or was just cut from it, is the author's even if the chat quoted
  it.
- **The model that answered**, as the reply names it, so `openrouter/auto`
  or a local server's own model is recorded by its real name. Without one,
  the model asked for. A local model's folder is never shown.
- Recording is always on, because a record that could be paused would not be
  worth showing. An undone or deleted block stays, with nothing left.

### 2. How much survives

- Each block has ranges in the source that follow every edit, as tracked
  changes do. Text typed inside one splits it and is the author's; deleted
  text is gone; undo and redo bring the ranges back.
- Of a replacement, only the words that differ are the model's (`diff.ts`).
- Cut, dragged or copied text takes its ranges with it.
- A block's share is by letters and digits. The document's share is by words
  of prose (the runs the lint rules read): a word is the model's when more
  than half of it is.

### 3. The statement and the report

- Both are in the **Versions** view. The statement uses Elsevier's title and
  wording, the one publisher template found with fixed words (policy read
  December 2026). The author edits it, then copies it or adds it to the
  document as a section before the references. Adding it again replaces it.
- It says that the author reviewed the text, which the app can't know, so the
  panel asks them to check it.
- The report is a LaTeX document printed by the app's own engine. A
  version's report uses the ranges kept when it was saved, and prints the
  SHA-256 of its source, the same one its preprint is stamped with.

### 4. Storage

IndexedDB, in a database of its own (`latex-emulator-ai-use`), and workspace
backups. Never in the `.tex`, project folders or shared links, and never sent
anywhere.

## Consequences

- It is the author's own evidence, not proof: it lives in their browser and
  can be edited there. The report says so.
- Not covered, and the report says so: other AI tools, shorter copied
  passages, text retyped by hand, and questions or review comments that put
  no text in the document.
- Text written before this feature has no record, so the panel and report
  give the date recording began. A version saved before then, or opened from
  a folder, has no report.
- Clearing a chat doesn't clear the record. Deleting the document does.
- Claude's server-side fallback (`providers.ts`) may answer with another
  model; the record has the one named at the start of the reply.
