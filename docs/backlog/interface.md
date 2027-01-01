# The interface: toolbar, side bars and panels

Open work on the app around the editor and the page. How these files work: [backlog.md](../backlog.md).

## In progress

- **The toolbar and the assistants' buttons**, one stack of PRs:
  the side bar's width (#247), the chat's button in the toolbar (#254), and
  buttons for the plan and the comments and changes beside it (#249), and a name
  for each part the assistant speaks in (#250, ADR 0089); the app's name
  once, with links to the documentation and to report an issue (#244); done. Follow-up: what
  it is told in one should be known in the others. The Documentation button opens the README until there is a
  guide for people who use the app.

## For AGENTS.md

- §5: `src/assistant/roles.ts`, the assistant's roles and their names (ADR 0089).
- §5's components: `assistant-buttons/`, the toolbar's buttons for the assistants (#249, #254).
- `docs/backlog.md` needs a row for this file: "The interface", ADRs 0089 to 0091.
- §7's last paragraph, or §11's list of preferences in `localStorage`: the side bar's
  width is remembered too (#247).
