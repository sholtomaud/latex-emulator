# The interface: toolbar, side bars and panels

Open work on the app around the editor and the page. How these files work: [backlog.md](../backlog.md).

## In progress

- **The toolbar and the assistant's panels**, one stack of PRs, done: the side
  bar's width (#247); buttons for Chat, Plan and Review (#254, #249), and those
  names on what the assistant writes (#250, ADR 0089); the app's name once, with
  links to the documentation and to report an issue (#244); and renaming the
  document in the toolbar (#245).

- **Reading and writing in little room**, done: the side bar and Chat never
  cover the text between them, and a host's toolbar is lower (#305); the preview in
  its own window (#306, ADR 0104).

## Deferred follow-ups

- The preview's window opens on the app's screen. The Window Management API could
  put it on the second one, and remember where it was, with the author's permission.

- What the author tells the assistant in one panel should be known in the others
  (ADR 0089).
- The Documentation button opens the README until there is a guide for people who
  use the app.

## For AGENTS.md

- §5: `src/theme/`, the look a host gives the app, and `src/preview-window/`, the
  preview in its own window (ADR 0104).
- §7, "Pagination in the preview": in a host, Automatic fills a narrow pane with
  the text where the whole page would be too small to read (#305).

- §5: `src/assistant/roles.ts`, the assistant's roles and their names (ADR 0089).
- §5's components: `assistant-buttons/`, the toolbar's buttons for the assistants (#249, #254), and
  `document-name/`, the document's name there (#245).
- `docs/backlog.md` needs a row for this file: "The interface", ADRs 0089 to 0091.
- §7's last paragraph, or §11's list of preferences in `localStorage`: the side bar's
  width is remembered too (#247).
