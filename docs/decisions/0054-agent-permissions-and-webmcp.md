# 0054: What outside agents may do, and WebMCP

Status: accepted (December 2026). The second of three parts of #92.

## Context

ADR 0053 made the app's actions callable. Agents outside the app now need a
way in, and the author needs to decide what each may do, see what it did,
and undo it. A document can hold text somebody else wrote, including text
written to steer an AI agent.

## Decision

### 1. Permissions belong to the author

- **Per agent and per document:** no access (the start), read, propose, or
  edit. They are set under Assistant setup → Agents and nowhere else. No
  command changes them, so nothing in a document can.
- **Zotero** follows the document's permission: read with read, suggest changes with propose (ADR 0024 §8),
  write with edit. With no document open an agent can do nothing.
- A permission is checked when a call starts and again when it changes the
  document. If the author has opened another document or taken the
  permission back meanwhile, the call stops.
- "Propose" makes tracked changes and comments. "Edit" changes the text at
  once, still undoable.

### 2. Every call is logged

- With the agent, the command, its arguments (long ones cut to 300
  characters), the intent it gave and the outcome, refusals too: 500 calls
  for each document.
- Permissions and the log live in a database of their own and are **not in
  backups**: restoring one must not let an agent in.
- An agent's text goes into the AI-use record (ADR 0040) under the
  agent's own name. Which model it runs isn't known, and the statement says
  "the AI agent …" for the author to complete. The record counts a
  proposal from when it is made; rejecting it leaves none of its words.

### 3. WebMCP

- Where the browser has `document.modelContext`, the commands the author
  allows are registered as tools. The rest are not, so an agent never sees
  what it can't use. Without WebMCP nothing changes.
- **The API is Chrome's experiment.** Checked against its documentation in
  December 2026: `navigator.modelContext`, named in #92, was removed in
  Chrome 152; `registerTool` takes an `AbortSignal` to unregister.
- Tools carry its hints: read-only, that results contain untrusted text,
  and that `edit` commands are consequential.
- All agents in the browser share one permission, "Browser agent": the
  page can't tell them apart.

## Consequences

- WebMCP works on the published site only once the site has an origin trial
  token, which its owner must request, or in a browser with the flag on.
  The tests use a stand-in for the browser's object.
- A browser agent acts inside the user's browser, so the permission limits
  the tools, not what an agent could do by clicking in the page.
- An institution's upper limit (#68) can be applied in one place,
  `AgentsController.access`.
