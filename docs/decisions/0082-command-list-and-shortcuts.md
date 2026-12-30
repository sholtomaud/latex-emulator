# 0082: A command list and one table of shortcuts

Status: accepted (December 2026). Issues: #218, #228, #229.

## Context

A few actions had shortcuts, each with its own test in `src/util/`, its own
branch in the app shell and its keys typed again in a tooltip. Nothing listed
them. Panels could be opened from the keyboard only in part, and no shortcut
worked after a click on the rendered page, which is a window of its own.

## Decision

- **One table**, `UI_COMMANDS` (`src/palette/ui-commands.ts`): each command's
  title, the words people look for it by, its shortcut and where it is done.
  The key handler, the command list, the tooltips (`data-command`) and the
  editor's own bindings read it. A test fails if two commands share a shortcut
  or one starts another.
- **The list** opens with Ctrl/⌘+Shift+P, F1 (Firefox may keep the first for a
  private window) or the toolbar's button. Titles say what the command would
  do now ("Close the preview"). It is a combobox over a listbox in a modal
  `<dialog>`. The commands of extensions that are on join it (ADR 0069).
- **Not the command layer of ADR 0053.** That one is for agents, hosts and
  extensions: typed arguments, permissions, results, a public version. These
  take no arguments, move the focus and change what is on screen, which no
  agent needs. Most press the control that already does the job, so a command
  and its button can't drift apart.
- **Side bar views are two strokes**, Ctrl/⌘+K and a letter. Ctrl/⌘ with a
  digit switches browser tabs, and Ctrl+Alt with a digit types `{` or `@` on
  many European keyboards. Monaco has sequences on Ctrl/⌘+K too: it still sees
  the keys, and those that aren't ours are its own. On a Mac only ⌘K starts
  one, as Ctrl+K deletes to the end of the line.
- **From the page**, `<latex-preview>` passes on the keys it doesn't use.
- **The last three commands used** are on top until something is typed (#228).
  Only those chosen in the list count: shortcuts such as Ctrl/⌘+S would push
  out the rest. They are a preference in `localStorage`. Ten are kept, so one
  that can't be used now gives its place to the next.
- **Search Zotero** (#229) opens a second box in the list's place. Enter
  searches, then adds the chosen work to the `.bib` file the document lists;
  Ctrl/⌘+Enter follows its `zotero://select` link. It searches on Enter, not
  while typing, as ADR 0009 asks. A work whose authors, year and title are in
  the library already isn't added again.
- Closing the panel that has the focus puts the cursor back in the text.

## Consequences

- A new panel, setting or action needs one entry to be found, and a shortcut
  only if it earns one.
- Shortcuts can't be changed by the user yet. With one table, that is a
  preference read on top of it.
- Commands name controls by selector, so renaming a class can break one.
  `e2e/specs/command-list.spec.ts` runs most of them.
