# The assistant, the Zotero plugin and embedding

Open work on the assistant, its tools, our Zotero plugin, the embeddable components. How these files work: [backlog.md](../backlog.md).

## In progress

- **The command layer** (#92, ADR 0053) is done: the commands, with the
  assistant's tools moved onto them; permissions for each agent, the call
  log and WebMCP (ADR 0054); the local MCP bridge (ADR 0055).
  Follow-ups: an origin trial token for WebMCP on the published site;
  the app's own buttons calling the commands; a named author for an
  agent's comments and tracked changes; trying the bridge with each agent
  (Claude Code, Codex, Claude Desktop), which CI can't.

- **Embeddable components** (#77, ADR 0032) for GSSK Studio's Write pane
  (sholtomaud/gssk-studio#96). Done: `<latex-document>` and
  `<latex-source-editor>`, one `PreviewFrame` for the app and embedders,
  `npm run build:embed`, and a bare host page under e2e. Also
  done (ADR 0033, `docs/embedding.md`): a host's SVG diagrams and charts
  (#122), figures offered, inserted and opened (#123), a project folder
  for pdflatex (#124), the build on Pages with types and an example host
  (#125), and `<latex-workbench>` (#126). The typed API for hosts
  (ADR 0056): the shared commands as methods, suggestions, a hosted
  iframe, and types generated from the schemas. Follow-ups: licence keys
  and the "Powered by" mark (waiting for #70); switching features off and a
  theme; rendered HTML as a result; sharing the host's Monaco instead of
  bundling a copy; loading the build from another origin without an iframe
  (its workers must be same-origin today).
- **The whole app in a host** (#288, #289, ADR 0101): done, for GSSK Studio's
  Write pane. Chats, style profiles, extensions and agents' permissions stay in
  the browser between sessions (#290, ADR 0102). It takes the host's colours and font
  (#304, ADR 0104). Follow-ups: an extension's open view keeps the colours it opened with; a way for the host
  to say that a paper was deleted, so that its chats go too; keeping the
  check-ins, the reviewed paragraphs and the author's CV as well.
- The writing assistant (ADR 0023), taken ahead of the agreed order on
  request: step 1 (the chat pane, setup and providers) is done. Now
  ADR 0025, in three PRs: ~~comments~~ (done), ~~tools in the chat~~
  (done: the zettel, document and comment tools), and ~~the reviewing
  agent~~ (done: "Review as I write" on changed paragraphs, zettels into
  `zk/inbox`). Small edits applied from the chat, and citations checked
  against the library and Zotero (#133, #134, ADR 0034), are done too;
  once track changes (#55) lands, an applied edit is recorded there
  (`requestEdit`). Follow-ups: a per-provider choice of model for the
  reviewer, and a count of its zettels in the status line.
  ~~Inline suggestions while typing~~ (done, ADR 0036, #130). Follow-ups:
  a shortcut that asks for one on demand, suggestions in the middle of a
  line, and measuring the wait against live providers (tests mock them).
- **Settling suggestions in comments** (#234, ADR 0083): done. Follow-up:
  asking the assistant to answer a comment of the author's own.
- **The Plan view** (#235, ADR 0084): done. Follow-ups: a target length for each
  section, moving sections by dragging them, and a planned section of the
  author's own, without the assistant.
- **Zotero plugin with Zettelkasten tools** (ADR 0024), taken ahead of
  versions on disk and local style rules at the maintainer's request
  (November 2026). Phase 1 is done: the plugin (MCP on Zotero's port,
  pairing, `search_items` and `get_item`), the References section to get
  it and connect, and a CI job running it in a real Zotero 10. Phase 2's
  zettel tools are done (plugin 0.3.0). The assistant calls them,
  and the reviewing agent makes zettels from a document's citations
  (ADR 0025). `get_annotations` and `get_fulltext` are done (plugin
  0.4.0). Next, phase 2's rest: `literature_note_create`.
  Agents can work on the library itself (#106, ADR 0024 §8, plugin 0.5.0):
  suggest fixes and merges, add notes, tags, collections and items.
  `zoteroPluginActions.addItem` adds a work from the app (for #76).
  Follow-ups:
  - fixes to an item's authors and type; group libraries;
  - Zotero 11 is out (December 2026) and `plugin.json` allows 10 only: test
    with 11 and widen the range;
  - a scheduled CI run against Zotero's latest release, so a new Zotero
    that breaks the plugin is noticed before users update;
  - test older Zotero versions before widening `plugin.json`'s range;
  - ~~one way of keeping secrets~~ (done: one vault, the password
    manager where there is one, else encrypted); the zotero.org key
    (ADR 0009) could offer Remember through it too.

- **The command list** (#218, ADR 0082): done, with the last three commands
  used on top (#228) and a Zotero search (#229). Follow-ups: citing the work
  found at the cursor, group libraries in that search, changing the
  shortcuts, and trying Ctrl+Shift+P in Firefox and Safari (F1 works there
  either way).

## Next

- **Zotero plugin** (ADR 0024; phase 1 done). Our own Zotero plugin serving MCP on
  Zotero's own port (`/latex-emulator/mcp` on 127.0.0.1:23119), paired
  with the app by a code shown in Zotero, with read tools, Zettelkasten
  tools (Luhmann IDs, Related links, literature notes, an `zk/inbox` tag
  for agents' notes) and, later, preprint versions. Four phases:
  - ~~skeleton, pairing and read tools, and a CI job with a real
    Zotero~~ (done);
  - ~~Zettelkasten tools~~ (done, plugin 0.3.0; annotations and full
    text, 0.4.0; literature notes still to do);
  - ~~Zotero search and typeahead through the plugin~~ (done, plugin
    0.2.0); a document's references as a collection;
  - preprint versions with linked project files.

  No vector index at first; if needed, embed only the zettels with
  `llama-server --embedding` (ADR 0024 §4).

- **The writing assistant** (ADR 0023), in steps:
  - ~~the chat pane (pinned or floating, resizable), Assistant setup,
    and providers: Claude, OpenRouter, Gemini, a local llama.cpp
    server~~ (done, November 2026);
  - profiles: several assistants with their own prompts, each task
    routed to its own endpoint (several local servers on their own
    ports);
  - ~~chat: insert a suggested block at the cursor or replace the
    selection; ask about the selection~~ (done, November 2026);
  - chat follow-ups: send the `.bib` entries cited; a token/cost
    estimate per message;
  - paragraph checks on pause, structured findings, the cache;
  - audits on demand and the readiness traffic lights;
  - the Z3 logic check (a second runtime dependency, with its own
    justification);
  - auto-zettel suggestions through the Zotero plugin.
- **Back-filling zettels with a local model** (llama.cpp's
  `llama-server`, not Ollama), a resumable job over the library:
  - per item: metadata, abstract, annotations and child notes, within a
    context budget for a model that fits in 32 GB RAM; full text only by
    map-reduce when needed;
  - output: draft zettels tagged for review (e.g. `zk/draft`, `zk/llm`),
    never silently made permanent;
  - idempotent (processed items are marked), checkpointed,
    rate-limited, with a dry run first.

## For AGENTS.md

- §5: "`palette/`: the command list and shortcuts (ADR 0082): one table, key
  sequences, search (pure, tested), and its browser wiring"; under
  `components/`: "`command-list/`: the list (Ctrl/⌘+Shift+P)" and
  "`zotero-search/`: the Zotero search it opens". `src/util/`
  no longer has `shortcuts.ts`.
- §14, step 13: "✅ A command list and shortcuts for every panel (ADR 0082),
  with a Zotero search in it."
  A new action the user can take gets an entry in `UI_COMMANDS`.
- §5, `assistant/`: add "`pane-status.ts`: what the pane says is sent, and
  its problems". §14, step 14: "✅ The pane is all chat, its settings behind
  a button (ADR 0023, #220)."
- §5, after `comments/`: "`plan/`: the article's plan (ADR 0084): the document's
  sections and those suggested, and settling them (pure, tested), and its browser
  wiring"; under `components/`: "`plan-panel/`: the Plan view". §14, step 14:
  "✅ The article's plan: suggested, approved and written section by section
  (ADR 0084)."
- §5, `assistant/`: add "`threads/`: the assistant at work in a comment (ADR
  0083)"; under `components/`: "`thread-actions/`: Approve and Reject on a
  comment, in the margin and the Comments view". §14, step 14: "✅ Approve,
  Reply and Reject on the assistant's comments (ADR 0083)."
- §5, after `assistant/`: "`commands/`: the command layer (ADR 0053): what
  the assistant, agents and embedding hosts can do, as named commands with
  schemas and permissions (pure, tested), and its browser wiring."
- §5, after `commands/`: "`bridge/`: the local MCP bridge (ADR 0055): a
  Node program the author downloads, and the app's side of it (tested
  together over HTTP)." And under `scripts/`: "`scripts/build-bridge.ts`:
  the bridge into <out>/bridge/".
- §5, `embed/`: add "the shared commands as methods (`embed-commands.ts`),
  and the iframe protocol (`frame.ts`, `client.ts`) (ADR 0056)". And under
  `scripts/`: "`scripts/embed-types.ts`: the commands' types in
  `src/embed/api.ts` (`npm run embed:types`)".
- §9: "Agents change nothing already in the user's Zotero: they suggest, and
  the user accepts in the app. What they add is tagged `added-by-ai`
  (ADR 0024 §8)."
- §14, step 14: "✅ The command layer, agents' permissions, WebMCP and the
  local MCP bridge (ADRs 0053 to 0055)."
- §5, after `embed/`: "`hosted/`: the whole app inside a host that keeps the
  document (ADR 0101, `npm run build:hosted` → `dist-hosted/`)". §10, test
  suites: the Embed suite also runs `dist-hosted/`. §11, on storage: "In hosted
  mode the host keeps the document; only preferences and what is the author's own
  (ADR 0102) are stored, under the host's name. A new store for a document must
  be in the backup, and heard in `src/hosted/hosted-service.ts`; one for the
  author, listed in `src/hosted/hosted-name.ts`." §14, step 14: "✅ The whole app in a host
  (ADR 0101)."
