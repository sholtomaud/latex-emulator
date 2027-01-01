# 0100: One work, one entry

Status: accepted (January 2027).

## Context

Adding a reference compared citation keys and never the work. Adding a DOI that was
there already made `brown_energy_2004a` beside `brown_energy_2004`. The assistant made
duplicates too: it cited a work by the key Zotero gives it, which the library had under
another. Nothing in the app could then repair the `.bib` file, whose text couldn't be
opened, and the assistant had no tool for it.

## Decision

- **Every way of adding a reference ends in `BibLibrary.addEntry`, which looks for the
  work first** (`src/references/same-work.ts`) in every file, and answers with the entry
  that is there. Two entries are one work when they have the same DOI (or arXiv number)
  and titles that agree; or, unless both have a DOI, the same title (with or without its
  subtitle), authors, year and kind, and no volume, page or edition that differs. A web
  page without a title goes by its address. When it isn't sure, they are two works,
  because the answer stops a reference being added.
- **A DOI that is in the library isn't looked up.** A work of Zotero's that the library
  has is offered under the library's key, and the assistant is told that key.
- **Merging** (`src/references/duplicates.ts`): References says which works a file has
  twice, and Merge duplicates makes one entry of each. The key the open document cites
  most stays, and the entry gains the fields it lacked. It can be undone until the next
  merge or reload.
- **Old keys go on working.** The entry keeps them in `ids`, biblatex's field for this,
  which BibTeX styles ignore. The library is shared (ADR 0020), so other documents and
  saved versions may cite them. Where a text does, BibTeX is given the entry under that
  key as well (`src/references/old-keys.ts`): in the preview, the project folder, the
  arXiv package and a shared link. The open document's citations are changed to the key
  that stays; another document offers it when it is open.
- **Only within a file.** Two documents may each list one of two files, and dropping an
  entry from either would break one of them.
- **A `.bib` file opens in an editor** (Edit, in References), saved only by Save. If the
  file changed meanwhile, it says so before replacing it.
- **The assistant has `references_duplicates` and `references_merge`.** It can merge what
  the app finds to be one work, or a pair it names if their titles and first authors
  agree (a preprint and its article). Its changes to the document's citations wait as
  suggestions. It can't write to the `.bib` file in any other way.

## Alternatives

- **Changing the citations in every document.** Saved versions can't change, and a
  closed document's comments and tracked changes are kept by position.
- **Merging when a file is imported.** A project cites its own keys, so its entries come
  in as they are, and the notice offers to merge them.

## Consequences

- A document that cites a work by its old key and its new one lists it twice until its
  citations are updated.
- A `.bib` file downloaded by itself has the old keys only in `ids`, which pdflatex
  doesn't read. The project download has them as entries.
- Two works that differ only in what an entry leaves out can be taken for one. The
  author can add the second in the `.bib` editor.
