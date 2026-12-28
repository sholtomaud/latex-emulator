# 0053: One command layer under the assistant, agents and hosts

Status: accepted (December 2026). The first of three parts of #92.

## Context

The assistant's tools (ADR 0025) were the only way to drive the app other
than its interface, and they lived in the assistant. Outside agents (#92),
pages that embed the components (#77) and extensions (#71) need the same
things done, with permissions, and each would otherwise get its own copy.

An agent also needs more than the raw text: a way to name a part of the
document that survives the author's typing, and an answer to "what did my
edit break?".

## Decision

### 1. A command is data

- `src/commands/` holds one table, `COMMANDS`. Each has a name, a title, a
  description, a JSON Schema for its arguments, the permission it takes,
  and a function. The argument types in TypeScript come from the schema
  (`Infer`), so the two can't disagree. The schemas use the plugin's small
  subset and its checker (ADR 0024), with `enum` added.
- `runCommand` is the one way in. It checks the caller's permission, then
  the arguments, then runs. It never throws: an answer is a value, or a
  stable code (`not-allowed`, `stale`, `not-found`…) and a sentence.
- **Permissions** are `none`, `read`, `propose` or `edit`, each including
  the ones before it, separately for the open document and the Zotero
  library.
- The commands see the app only through `CommandHost` (`host.ts`), so they
  run in Node. `commands-service.ts` is the browser's.
- `COMMANDS_VERSION` follows semantic versioning: removing or renaming
  anything raises the major number.

### 2. Reading by structure

- `get_outline` gives the tree of sections and the blocks in them;
  `get_node` one part's text, with what it cites and refers to.
- **Ids come from the content**, so nothing is remembered between calls:
  `label:sec:methods` for anything with a `\label`, `section:<title>` for
  other headings, and for the rest its kind and a hash of its text. Edits
  elsewhere never change an id. A paragraph's id stops matching when the
  paragraph changes, which is what is wanted.
- Each part also has a `rev`, a hash of its text.

### 3. Edits

- An edit names what it changes by an exact quote, or by an id. **Never by a
  line number alone**: a line only picks between copies of the same quote.
  Replacing by id takes the `rev` it was read at, and is refused as `stale`
  if the text has changed.
- `propose_edit` makes a tracked change (ADR 0035) with the caller's name
  and intent as its note. `apply_edit` makes the edit at once and needs the
  `edit` permission.
- New citations must exist (ADR 0034), for every caller.
- Both answer with a **check**.

### 4. The check

- `check` gives the findings the editor shows, worst first, with their
  codes and places; undefined references and citations; and what the
  emulator doesn't support. After an edit it also gives the typeset blocks
  that changed, whatever the reason: a reference renumbered two sections
  away is listed.
- **Lines and pages are measured, pages only as an estimate.** The browser
  decides the real page breaks when it prints (AGENTS.md §7), so the page
  count is the preview's height over `\textheight`.
- `pdflatex` is always null: there is no TeX here. An agent with one can
  call `export_project` and run it.
- It waits up to four seconds for the preview and the language worker to
  see the new text, and says `complete: false` if they haven't.

### 5. The assistant

- `AssistantTools` is now a caller of the commands. Its tools keep their
  names, and the chat gains `get_outline`, `get_node`, `check`,
  `lookup_citation` and `verify_doi`.
- It keeps `document_edit`, which puts a card in the chat (ADR 0034). It
  shares its checks with `propose_edit`.
- The reviewer's tools are unchanged.
- Arguments are now checked against the schema, so a call with an argument
  the tool doesn't have is refused where it used to be ignored.

## Consequences

- WebMCP, the local MCP bridge and the embeddable components can each be a
  thin adapter over `COMMANDS`.
- The app's own buttons still call its services directly. Moving them would
  touch every component and gain nothing yet.
- Comment threads only know "assistant" as an author, so an agent's
  comments begin with its name.
- A small hash is enough for `rev`: it notices changes and is not a
  security check.
- `verify_doi` lets the chat's model send a DOI to doi.org
  (`docs/outbound/commands.md`).
