# 0028: Importing Overleaf and Prism projects

## Context

OpenAI's Prism is being retired, and all project data will be deleted
when it shuts down (the issue tracking this, #53, gives 1 January 2027).
Its users need somewhere to take their projects. Overleaf users who want to try the app
need the same one-step move. Both services download a project as a zip:

- Overleaf's "Download source" zips the project's files: the main `.tex`
  (usually `main.tex`), the files it `\input`s, figures and `.bib` files.
- Prism's project-menu "Export (zip)" downloads one project. Its "Export all
  projects" puts one folder per project in the zip, plus a
  `conversations/` folder of chat JSON and, when something failed,
  `export-errors.json` (OpenAI's Prism to Codex migration guide).

The app could already open a project folder (ADR 0015 B) and read
untrusted zips (`util/zip.ts`, ADR 0019). Multi-file projects
(`\input`/`\include`) are Tier 3 (AGENTS §6), and nearly every real
Overleaf or Prism project uses them.

## Decision

- **The Import button takes a `.zip` as well as a `.tex`.** It is in
  Explorer, next to New document, so it's where a new user looks. There is
  no separate menu item.
- **Finding the projects** (`src/workspace/project-import.ts`,
  `projectRoots`): a folder with a `.tex` file at its top level is a
  project. Otherwise each subfolder is looked at, at most three levels
  down. That covers files at the top of the zip, a single project folder,
  and a folder per project. `__MACOSX/`, `.DS_Store`, `conversations/` and
  `export-errors.json` are ignored. A zip with no `.tex` file says so.
- **Each project is read the way an opened folder is** (`readProject`).
  The main file is chosen in this order: the file named after the folder,
  then `main.tex` if it has `\begin{document}`, then any file with
  `\begin{document}`. The `.bib` files that `\bibliography` lists go into
  the library, merged by ADR 0020's rule. Images that `\includegraphics`
  uses go to the document's Images at the same paths. The document takes
  the project folder's name, or the zip's name when the files are at the
  top.
- **`\input` and `\include` are merged into one document**
  (`src/workspace/tex-inputs.ts`), because the emulator can't show a
  multi-file project yet. Each one is replaced by the file's text, the way
  TeX reads it:
  - `name` becomes `name.tex` unless it already has an extension.
  - Paths are relative to the project folder.
  - `\include` gets latex.ltx's `\clearpage` before and after.
  - The file's last line end is dropped, as TeX turns it into a space, so
    no blank line (paragraph) appears. If that last line ends in a
    comment, the line end is kept so the comment doesn't swallow the rest.
  - Commented-out inputs, paths that leave the folder, and a file that
    inputs itself are left as they are.

  The merged document still compiles with pdflatex. This applies only to
  imports. An opened folder is saved back to, so its files stay as they
  are.

- **The report** (`importReport`) is shown under the document list. It
  says what was imported and how many images came with it, which files
  were merged and why, which files the zip lacks, and which commands,
  environments or class the emulator doesn't support yet. That last list
  comes from the parser's own warnings, each named once. The usual
  diagnostics then mark each place in the editor.

## Consequences

- A typical Overleaf or Prism project opens in one step and looks right
  wherever the emulator supports what it uses.
- The project's file structure is not kept. When multi-file projects land
  (Tier 3), imports should keep the files, and this merge goes away.
- Prism's chat history, Overleaf's history and comments, and compiled
  PDFs and `.aux` files are not imported. Neither service exports
  comments in its zip.
- Files the document doesn't use (unused figures, other `.tex` files) are
  left behind, as when a folder is opened.
