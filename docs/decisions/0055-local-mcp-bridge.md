# 0055: The local MCP bridge

Status: accepted (December 2026). The last of three parts of #92.

## Context

Claude Code, Codex and other agents on the author's computer speak MCP. The
app is a web page: it can't listen for them. Something on the computer has
to stand between them. ADR 0053 has the commands, ADR 0054 the permissions
and the log.

## Decision

### 1. A small program that passes calls on

- `src/bridge/`, built into one file without dependencies,
  `latex-emulator-bridge.mjs`. The app offers it for download; the author
  runs it with Node 20 or later. Node because the agents' users have it,
  and because it runs a file the author can read (17 KB, not minified).
- Agents call `http://127.0.0.1:23130/mcp`. The app asks `/app` for calls
  and is kept waiting until there is one (long polling), so plain `fetch`
  does and the CSP needs no change.
- **The bridge decides nothing.** It keeps no document and no permission:
  every call is run by the app as that agent (`AgentsController.call`), so
  what the author allows, the log and the AI-use record are the same as in
  ADR 0054.
- With several tabs open, calls go to the one the author used last.
- Not inside the Zotero plugin, which already serves MCP (ADR 0024): an
  author without Zotero can use agents too.

### 2. Who may use it

- It listens on 127.0.0.1 only, and refuses any other `Host` (DNS
  rebinding).
- `/app` answers only the app's own origins: the published site, and the
  two addresses of a checkout. `/mcp` refuses every request from a web page.
- **Pairing:** the author copies a six-digit code from the terminal into the
  app. A code works once; after five wrong ones pairing is off until the
  bridge restarts. The app then has a token, for the session or, with
  Remember, in the vault.
- **Each agent has its own token**, made when the author adds it in the
  app and shown once. It starts with no access to any document. Removing
  the agent ends its token.
- The bridge keeps only hashes of the tokens, in
  `latex-emulator/bridge.json` in the user's configuration folder, readable
  by that user alone.

### 3. Two generations of MCP

- The revision of 2026-07-28 has no sessions and no `initialize`: every
  request says its version, and `server/discover` replaces the opening.
  Clients from before still open with `initialize`. The bridge serves both
  (2025-03-26 to 2026-07-28), with JSON answers and no event streams.
- It lists every command, whatever the agent may do now: clients ask for
  the list once, when they start, and the author may allow more later. A
  call that isn't allowed says where the author can change that.
- The app sends the list when it connects, so an older bridge offers a
  newer app's commands.

## Consequences

- The app must be open for an agent to work. If it isn't, the agent is told
  to ask the author to open it.
- Another program run by the same user could read the browser's or the
  agent's own files, and so a token; the bridge can't prevent that.
- Chrome asks the author once whether the site may reach this computer.
- Safari has long blocked requests from an https page to `http://127.0.0.1`
  (WebKit bug 171934), so expect the bridge not to work with the published
  site there. Not tested in Safari.
- Agents that only speak MCP over standard input and output can't use it.
- The bridge is trusted as the site is. It isn't signed, and doesn't
  update itself; the app must keep working with older ones
  (`src/bridge/protocol.ts`).
