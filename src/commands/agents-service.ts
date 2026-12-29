/**
 * Outside agents in the browser (ADR 0054): one controller following the
 * open document, kept in IndexedDB (in memory when that is unavailable),
 * and the page's WebMCP tools where the browser has them.
 */
import { workspaceStore } from '../store/workspace-store.ts';
import type { WorkspaceStoreState } from '../store/workspace-store.ts';
import { AgentsController, BROWSER, MemoryAgents } from './agents.ts';
import type { AgentStore } from './agents.ts';
import { appHost } from './commands-service.ts';
import { WebMcpTools } from './webmcp.ts';
import type { ModelContext } from './webmcp.ts';
import { policy } from '../policy/policy-service.ts';

let ready: Promise<AgentStore> | null = null;
const db = () =>
  (ready ??= import('../storage/agents-db.ts')
    .then((m): Promise<AgentStore> => m.IndexedDbAgents.open())
    .catch(() => new MemoryAgents()));

export const agents = new AgentsController({
  store: {
    agents: async () => (await db()).agents(),
    putAgent: async (a) => (await db()).putAgent(a),
    deleteAgent: async (id) => (await db()).deleteAgent(id),
    calls: async (id) => (await db()).calls(id),
    addCall: async (c) => (await db()).addCall(c),
    deleteCalls: async (ids) => (await db()).deleteCalls(ids),
  },
  host: appHost,
  openDocumentId: () => workspaceStore.getState().activeId,
  newId: () => crypto.randomUUID(),
  now: () => Date.now(),
});

/** Follow the open document; forget a deleted document's agents. */
let known = new Set<string>();
function follow({ activeId, documents }: WorkspaceStoreState) {
  if (activeId && activeId !== agents.store.getState().documentId)
    void agents.openDocument(activeId);
  const ids = new Set(documents.map((d) => d.id));
  for (const id of known) if (!ids.has(id)) void agents.forget(id);
  known = ids;
}
follow(workspaceStore.getState());
workspaceStore.addEventListener('change', ((
  e: CustomEvent<WorkspaceStoreState>
) => follow(e.detail)) as EventListener);

/** A policy lets agents in, or it doesn't (ADR 0065). */
export const agentsAllowed = !policy || policy.services.includes('agents');
const modelContext = agentsAllowed
  ? (document as Document & { modelContext?: ModelContext }).modelContext
  : undefined;
/** Whether this browser lets its agents use a page's tools. */
export const hasWebMcp = modelContext !== undefined;
if (modelContext) {
  const web = new WebMcpTools(modelContext, (name, args) =>
    agents.call(BROWSER, name, args)
  );
  const offer = () => web.offer(agents.commandsFor(BROWSER));
  offer();
  agents.store.addEventListener('change', offer);
}
