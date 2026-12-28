# Submission, templates and importing

Open work on submission packages, templates, the workbench layout, project import. How these files work: [backlog.md](../backlog.md).

## In progress

- **Submission packages** (#51). Done (ADR 0037): the arXiv package with
  its `.bbl`, and the pre-flight report. Next: a journal class at a time,
  each with fixtures; submission packs (a journal's limits and required
  sections as checks); OpenReview; a cover letter from the abstract.
  Follow-ups: leave comments out of the packed source, and upload a
  package to arXiv once to confirm it is accepted.
- **The on-ramp** (roadmap #74, step 2, agreed December 2026), in four
  PRs: ~~import Overleaf and Prism zips~~ (#53, ADR 0028; first because
  Prism deletes its data on shutdown), ~~plain-English errors with
  one-click fixes~~ (#89, ADR 0029; the pdflatex log reader waits for the
  pre-flight, #51), ~~paste from Word, Google Docs and Markdown~~ (#88,
  ADR 0030; still to do: images in rich text, footnotes, Word equations,
  super- and subscripts, and `.docx`/`.md` file import), and ~~a
  read-only share link that takes comments~~ (#90, ADR 0031; still to do:
  figures in the link, and a way to share long documents). Import follow-ups:
  keep the files of a multi-file project once `\input` is supported
  (Tier 3), and import `.docx`/`.md` through #88's converter.

## Next

- ~~**Activity bar and side bars** (ADR 0022)~~ (done, three PRs): the
  activity bar and primary side bar; the Explorer tree; the secondary
  side bar on the right with the Assistant shell. Later: a draggable
  width for the left side bar (the Assistant's is done), an Outline and
  a Problems view.

## Deferred follow-ups

- Explorer (ADR 0022): folder rows for images in subfolders; a real ARIA
  tree with a context menu for row actions; opening a `.bib` row to show
  its cited entries; make the `BaseComponent` render-once fix upstream in
  `sholtomaud/boba`.
