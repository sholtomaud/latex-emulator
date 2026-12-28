# 0048: Templates, and switching a document's format

Status: accepted (December 2026, part of #109).

## Context

#109 asks for a gallery to start a document in a venue's format and, more
usefully, a way to move an existing paper to another venue's. Doing that by
hand means retyping the title page: `article` puts every author in one
`\author`, `elsarticle` wants one each with labelled addresses.

The app lays out `article` and `elsarticle`. Other venues' classes are still
to come (#51).

## Decision

- **One dialog**, "Templates and formats", opened from the Documents header.
- **Templates** (`src/templates/templates.ts`) are whole documents with
  [brackets] where the author writes: two articles, Elsevier, ICLR, NeurIPS
  and TMLR. Starting from a venue's template also picks its submission pack
  (ADR 0047).
- **Venue style files are not shipped.** They are not ours. The template
  loads the style and says which file to fetch.
- **Switching** (`switch.ts`, pure) goes between `article`, `elsarticle` and
  the three style files. It rewrites the class and its options, the title
  page, how natbib is loaded, and the bibliography style.
- **It makes edits, not a new text.** The body is untouched, so comments and
  tracked changes there keep their places, and one undo takes it all back.
- **The author sees the changes first**, with what the new venue's pack would
  then report, and presses Switch.
- **Nothing is dropped in silence.** Front matter with no place in the new
  format stays as a comment, and the list says so.
- **An anonymous copy** is a new document, made from the report. Removing
  the names in place would lose them.

## How it is checked

- `npm run check:projects` compiles every template, and every fixture
  switched to the other class, with pdflatex and bibtex. The venue styles
  are stood in for by empty files. It found `\\ [Department]`, where LaTeX
  takes the bracket for a length; the app's own parser does not complain.
- A unit test switches a paper to `article` and back and compares its title,
  authors, abstract and keywords.

## Consequences

- ICML is not in the gallery: its title page has commands of its own
  (`\icmltitle`), which the app can't show. Its pack still checks a paper.
- IEEE, ACM, ACL, Springer, APA and thesis templates wait for their classes.
- Several names in one `\author{A, B and C}` are not split. The list asks
  the author to, because the commas could belong to an address.
- Macros the author defined for the old title page are not followed.
- `highlights` and `graphicalabstract` are now known commands. pdflatex sets
  each on a page of its own; the preview leaves them out.
