# 0045: A co-author's Word file, back into the LaTeX

Status: accepted (December 2026). Issue #52, the import half (0038 is the
export).

## Context

A co-author edits the Word download with track changes and comments, and
sends it back. The LaTeX is the source of truth, and the author may have gone
on writing meanwhile. The file has been through Word, LibreOffice or Google
Docs, each of which rewrites its XML.

## Decision

### 1. Compare with the export, not with the document

- Each download is remembered in the browser: the LaTeX it was made from, and
  its text with the source position of each part (ADR 0043). The file carries
  only a random id, as a custom property. The LaTeX is not put in the file:
  its `%` comments are not the co-author's to read.
- The last ten exports of each document are kept, in a database of their own
  (`latex-emulator-word-exports`).
- Without the record (another browser, or a program that dropped the
  property), the file is compared with the document as it is now, and the
  message says so. A file sharing too few words with it is refused.

### 2. The text decides, the tracked changes only sign

- The reader (`src/docx/reader.ts`, our own, no dependency) takes the text
  with every tracked change accepted. It is compared with the export word by
  word, so edits made with tracking off come back as well.
- The file's own insertions and deletions say who made a change and when.
- DTDs are refused, so there are no entities to expand or fetch.

### 3. Only prose is edited

- Each change becomes a tracked change in the co-author's name, waiting to be
  accepted (ADR 0035), all in one undo step. New paragraphs, headings, list
  items, footnotes, bold and italic are written as LaTeX.
- What LaTeX makes is left alone: numbers, citations' text, equations, the
  shape of a table. Such a change becomes a comment there, saying what the
  co-author wanted. Nothing they did to the text is dropped without a word.
- An edit is made only if the source it replaces and the text it puts in each
  have their braces, dollars and environments paired. Otherwise it becomes a
  comment too.
- Where the author has changed the same words since the export, theirs stay,
  and the co-author's version is a comment.

### 4. Comments are threads

With replies, "resolved", names and dates, on the words they were on.
Importing the same file twice adds nothing.

## Consequences

- Not brought back: changes to formatting only (counted in the message),
  pictures, and edits to a table's rows and columns.
- A program that drops every equation (Google Docs can) is noticed, and its
  missing equations are not taken for deletions.
- Workspace backups don't hold the remembered exports.
- Checked: each fixture sent through LibreOffice 24 and back shows no
  changes. The tracked changes and comments in the tests follow the XML Word
  writes; not yet tried with a file saved by Word itself.
