/**
 * The assistant in the browser (ADR 0023): one controller for the app,
 * following the open document, with remembered keys in the app's vault
 * (the browser's password manager, else encrypted on this device) and
 * chats in IndexedDB (in memory when unavailable).
 */
import { AssistantController, MemoryChats } from './assistant-controller.ts';
import type { ChatStore } from './assistant-controller.ts';
import { KeyStore } from './key-store.ts';
import { policy } from '../policy/policy-service.ts';
import { AssistantTools } from './assistant-tools.ts';
import type { Role } from './roles.ts';
import type { AssistantToolDeps } from './assistant-tools.ts';
import { agents } from '../commands/agents-service.ts';
import { withExtensionTools } from '../extensions/extensions-service.ts';
import { appHost } from '../commands/commands-service.ts';
import { ZOTERO_COMMANDS } from '../commands/reference-commands.ts';
import { documentStore } from '../store/document-store.ts';
import { PROVIDER_IDS } from './providers.ts';
import { appVault } from '../storage/app-vault.ts';
import { vaultSection } from '../storage/vault.ts';
import { readPref, writePref } from '../util/browser-prefs.ts';
import { workspaceStore } from '../store/workspace-store.ts';
import { uiStore } from '../store/ui-store.ts';
import type { Excerpt } from './context.ts';
import { sharedNotes, told } from './shared/shared-service.ts';
import { EditProposals } from './edits.ts';
import { citeChecker } from '../workspace/workspace-service.ts';
import { requestEdit } from '../store/editor-bridge.ts';
import type { WorkspaceStoreState } from '../store/workspace-store.ts';

export const assistantKeys = new KeyStore(
  appVault.canRemember ? vaultSection(appVault, PROVIDER_IDS) : null
);

/** Opened lazily; memory when IndexedDB isn't there. */
const chats: ChatStore = (() => {
  let ready: Promise<ChatStore> | null = null;
  const open = () =>
    (ready ??= import('../storage/assistant-chats.ts')
      .then((m) => m.IndexedDbChats.open())
      .catch(() => new MemoryChats()));
  return {
    get: async (id) => (await open()).get(id),
    put: async (id, m) => (await open()).put(id, m),
    delete: async (id) => (await open()).delete(id),
  };
})();

const writesToZotero = new Set(
  ZOTERO_COMMANDS.filter((c) => c.access !== 'read').map((c) => c.name)
);

/** The plan is asked for through the chat, and signs its own comments. */
let speaking: Role = 'chat';

/** Ask the chat for something in another role (ADR 0089). */
export async function speakingAs(
  role: Role,
  ask: () => Promise<unknown>
): Promise<void> {
  speaking = role;
  try {
    await ask();
  } finally {
    speaking = 'chat';
  }
}

/**
 * The model's tools (ADR 0025): the document and its comments only where
 * the author allowed reading it; Zotero through the paired plugin.
 */
export const toolDeps: AssistantToolDeps = {
  ...appHost,
  role: () => speaking,
  document: () => {
    const s = assistant.store.getState();
    return s.mayRead
      ? { name: s.documentName, source: documentStore.getState().source }
      : null;
  },
  remember: (text, replaces) =>
    sharedNotes.add({ text, at: Date.now(), role: speaking }, replaces),
  async zotero(name, args) {
    const r = await appHost.zotero(name, args);
    if (writesToZotero.has(name))
      void agents.noteAssistant(
        name,
        args,
        r.ok
          ? { ok: true, value: r.result }
          : { ok: false, code: 'failed', message: r.message }
      );
    return r;
  },
};

/** The edits the chat proposes, until the author decides (ADR 0034). */
export const proposals = new EditProposals({
  source: () => documentStore.getState().source,
  replace: (edit, proposed) =>
    requestEdit({
      ...edit,
      author: 'assistant',
      role: 'chat',
      by: assistant.sourceOf(proposed),
    }),
  settled: (edit) => {
    assistant.editSettled(edit);
    // Works it cites that only Zotero has join the library.
    if (edit.status === 'applied') void citeChecker.ensure(edit.text);
  },
});
const tools = new AssistantTools({
  ...toolDeps,
  propose: (edit) => proposals.add(edit),
});

export const assistant: AssistantController = new AssistantController({
  limits: policy?.assistant,
  fetch: (url, init) => fetch(url, init),
  chats,
  keys: assistantKeys,
  readPref,
  writePref,
  tools: withExtensionTools(tools, () => assistant.store.getState().mayRead),
  edits: proposals,
  told,
  checkCitations: (latex) => void citeChecker.checkText(latex),
});

/** Follow the open document; forget the conversation of a deleted one. */
let known = new Set<string>();
function follow({ activeId, documents }: WorkspaceStoreState) {
  const { documentId } = assistant.store.getState();
  const active = documents.find((d) => d.id === activeId);
  if (activeId && activeId !== documentId)
    void assistant.openDocument(activeId, active?.name ?? '');
  else if (active && active.name !== assistant.store.getState().documentName)
    assistant.renameDocument(active.name);
  const ids = new Set(documents.map((d) => d.id));
  for (const id of known) if (!ids.has(id)) void chats.delete(id);
  known = ids;
}
follow(workspaceStore.getState());
workspaceStore.addEventListener('change', ((
  e: CustomEvent<WorkspaceStoreState>
) => follow(e.detail)) as EventListener);

/** The editor's "Ask the Assistant about the Selection": open the chat with it. */
export function askAboutSelection(selection: Excerpt) {
  uiStore.setState({ assistantOpen: true });
  assistant.attach(selection, { focus: true });
}
