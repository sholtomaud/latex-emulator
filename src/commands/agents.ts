/**
 * Agents from outside the app (ADR 0054): what the author lets each one do
 * with each document, and a log of every call it makes. An agent starts
 * with no access. Only the interface changes that: no command can, so
 * nothing written in a document can talk an agent into more. Storage, ids
 * and the clock are passed in, so this is tested in Node.
 */
import { Store } from '../core/store.ts';
import { allows, runCommand } from './command.ts';
import type {
  Access,
  Caller,
  Command,
  CommandResult,
  FailureCode,
} from './command.ts';
import { COMMANDS } from './commands.ts';
import type { CommandHost } from './host.ts';

/** Agents in the browser itself, which come through WebMCP. */
export const BROWSER = 'browser';
/** The app's own assistant, in the log only. */
const ASSISTANT = 'assistant';

export interface Agent {
  id: string;
  name: string;
  /** By document id; a document that isn't here: none. */
  access: Record<string, Access>;
}

export interface AgentCall {
  id: string;
  at: number;
  agentId: string;
  /** Its name then. */
  agent: string;
  documentId: string;
  command: string;
  /** Long texts are cut. */
  args: Record<string, unknown>;
  intent: string;
  outcome: 'ok' | FailureCode;
  /** Why it failed. */
  message: string;
  /** The tracked change it made. */
  changeId?: string;
}

export interface AgentStore {
  agents(): Promise<Agent[]>;
  putAgent(agent: Agent): Promise<void>;
  deleteAgent(id: string): Promise<void>;
  calls(documentId: string): Promise<AgentCall[]>;
  addCall(call: AgentCall): Promise<void>;
  deleteCalls(ids: string[]): Promise<void>;
}

export class MemoryAgents implements AgentStore {
  private kept = new Map<string, Agent>();
  private log = new Map<string, AgentCall>();
  async agents() {
    return [...this.kept.values()];
  }
  async putAgent(agent: Agent) {
    this.kept.set(agent.id, agent);
  }
  async deleteAgent(id: string) {
    this.kept.delete(id);
  }
  async calls(documentId: string) {
    return [...this.log.values()].filter((c) => c.documentId === documentId);
  }
  async addCall(call: AgentCall) {
    this.log.set(call.id, call);
  }
  async deleteCalls(ids: string[]) {
    for (const id of ids) this.log.delete(id);
  }
}

export interface AgentsState {
  documentId: string | null;
  agents: Agent[];
  /** This document's, newest first. */
  calls: AgentCall[];
}

export interface AgentsDeps {
  store: AgentStore;
  host: CommandHost;
  /** The document in the editor at this moment. */
  openDocumentId: () => string | null;
  newId: () => string;
  now: () => number;
}

/** Calls kept for a document. */
const MAX_CALLS = 500;
const MAX_TEXT = 300;

const DENIED =
  'The author hasn’t let you work on this document. They can allow it in the app, under Assistant setup → Agents.';

/** Arguments for the log: long texts cut, anything nested as text. */
function brief(args: unknown): Record<string, unknown> {
  const cut = (s: string) =>
    s.length > MAX_TEXT ? `${s.slice(0, MAX_TEXT)}…` : s;
  const one = (v: unknown) =>
    typeof v === 'string'
      ? cut(v)
      : typeof v === 'object' && v !== null
        ? cut(JSON.stringify(v))
        : v;
  if (typeof args !== 'object' || args === null || Array.isArray(args))
    return { value: one(args) };
  return Object.fromEntries(
    Object.entries(args)
      .slice(0, 20)
      .map(([k, v]) => [cut(k), one(v)])
  );
}

/** A call's arguments in one line. */
export const callArgs = (c: AgentCall) =>
  Object.entries(c.args)
    .map(([k, v]) => `${k}: ${typeof v === 'string' ? `“${v}”` : String(v)}`)
    .join(', ');

export class AgentsController {
  readonly store = new Store<AgentsState>({
    documentId: null,
    agents: [{ id: BROWSER, name: 'Browser agent', access: {} }],
    calls: [],
  });
  private deps: AgentsDeps;
  private loaded: Promise<void> | null = null;

  constructor(deps: AgentsDeps) {
    this.deps = deps;
  }

  /** The agents the author allowed before, read once. */
  private load(): Promise<void> {
    return (this.loaded ??= (async () => {
      const kept = await this.deps.store.agents();
      const { agents } = this.store.getState();
      this.store.setState({
        agents: [
          ...agents.map((a) => kept.find((k) => k.id === a.id) ?? a),
          ...kept.filter((k) => !agents.some((a) => a.id === k.id)),
        ],
      });
    })());
  }

  async openDocument(documentId: string): Promise<void> {
    this.store.setState({ documentId, calls: [] });
    await this.load();
    const calls = await this.deps.store.calls(documentId);
    if (this.store.getState().documentId !== documentId) return;
    const mine = this.store.getState().calls;
    this.store.setState({
      calls: [
        ...mine,
        ...calls
          .filter((c) => !mine.some((m) => m.id === c.id))
          .sort((a, b) => b.at - a.at),
      ],
    });
  }

  private agent = (id: string) =>
    this.store.getState().agents.find((a) => a.id === id);

  /** What an agent may do with the open document. */
  access(agentId: string, documentId = this.deps.openDocumentId()): Access {
    return (documentId && this.agent(agentId)?.access[documentId]) || 'none';
  }

  /** The author's choice for the open document. */
  async allow(agentId: string, access: Access): Promise<void> {
    const { documentId } = this.store.getState();
    const agent = this.agent(agentId);
    if (!agent || !documentId) return;
    await this.save({
      ...agent,
      access: { ...agent.access, [documentId]: access },
    });
  }

  /** A new agent, with no access yet; its id. */
  async add(name: string, id = this.deps.newId()): Promise<string> {
    await this.load();
    const clean = name.replace(/\s+/g, ' ').trim().slice(0, 60) || 'Agent';
    await this.save({ id, name: clean, access: {} });
    return id;
  }

  async remove(agentId: string): Promise<void> {
    if (agentId === BROWSER) return;
    this.store.setState({
      agents: this.store.getState().agents.filter((a) => a.id !== agentId),
    });
    await this.deps.store.deleteAgent(agentId);
  }

  private async save(agent: Agent) {
    const { agents } = this.store.getState();
    this.store.setState({
      agents: agents.some((a) => a.id === agent.id)
        ? agents.map((a) => (a.id === agent.id ? agent : a))
        : [...agents, agent],
    });
    await this.deps.store.putAgent(agent);
  }

  private caller(agentId: string): Caller {
    const access = this.access(agentId);
    return {
      name: this.agent(agentId)?.name ?? '',
      document: access,
      // Proposing in Zotero is suggesting a change; writing takes "edit".
      library: access,
      denied: DENIED,
    };
  }

  /** The commands an agent may use on the open document. */
  commandsFor(agentId: string): Command[] {
    const caller = this.caller(agentId);
    return COMMANDS.filter((c) => allows(caller[c.on], c.access));
  }

  /** Run a command for an agent, and log it. */
  async call(
    agentId: string,
    command: string,
    args: unknown = {}
  ): Promise<CommandResult> {
    await this.load();
    const documentId = this.deps.openDocumentId();
    if (!documentId)
      return {
        ok: false,
        code: 'unavailable',
        message: 'No document is open in the app.',
      };
    const caller = this.caller(agentId);
    const { host } = this.deps;
    // Asked again at each step: the author may open another document, or
    // take the permission back, while the command waits for something.
    const still = () =>
      this.deps.openDocumentId() === documentId &&
      allows(this.access(agentId), caller.document);
    const result = await runCommand(
      COMMANDS,
      {
        ...host,
        document: () => (still() ? host.document() : null),
        suggest: (e, by) => (still() ? host.suggest(e, by) : null),
        edit: (e, by) => still() && host.edit(e, by),
      },
      caller,
      command,
      args
    );
    await this.log(agentId, documentId, command, args, result);
    return result;
  }

  /**
   * What the app's own assistant did in Zotero, in the same log: it needs
   * no permission here, but the author should be able to see it.
   */
  async noteAssistant(
    command: string,
    args: unknown,
    result: CommandResult
  ): Promise<void> {
    const documentId = this.deps.openDocumentId();
    if (documentId)
      await this.log(ASSISTANT, documentId, command, args, result);
  }

  private async log(
    agentId: string,
    documentId: string,
    command: string,
    args: unknown,
    result: CommandResult
  ) {
    const said = brief(args);
    const { intent, ...rest } = said;
    const made = result.ok
      ? (result.value as { change_id?: unknown } | null)?.change_id
      : undefined;
    const call: AgentCall = {
      id: this.deps.newId(),
      at: this.deps.now(),
      agentId,
      agent:
        agentId === ASSISTANT
          ? 'The assistant'
          : (this.agent(agentId)?.name ?? 'An agent you removed'),
      documentId,
      command: command.slice(0, 100),
      args: rest,
      intent: typeof intent === 'string' ? intent : '',
      outcome: result.ok ? 'ok' : result.code,
      message: result.ok ? '' : result.message,
      ...(typeof made === 'string' ? { changeId: made } : {}),
    };
    await this.deps.store.addCall(call);
    if (this.store.getState().documentId !== documentId) return;
    const calls = [call, ...this.store.getState().calls];
    this.store.setState({ calls: calls.slice(0, MAX_CALLS) });
    if (calls.length > MAX_CALLS)
      await this.deps.store.deleteCalls(
        calls.slice(MAX_CALLS).map((c) => c.id)
      );
  }

  /** Empty the open document's log. */
  async clearLog(): Promise<void> {
    const { calls } = this.store.getState();
    this.store.setState({ calls: [] });
    await this.deps.store.deleteCalls(calls.map((c) => c.id));
  }

  /** The document was deleted: its permissions and log go too. */
  async forget(documentId: string): Promise<void> {
    await this.load();
    for (const agent of this.store.getState().agents)
      if (documentId in agent.access) {
        const { [documentId]: _gone, ...access } = agent.access;
        await this.save({ ...agent, access });
      }
    const calls = await this.deps.store.calls(documentId);
    await this.deps.store.deleteCalls(calls.map((c) => c.id));
    if (this.store.getState().documentId === documentId)
      this.store.setState({ calls: [] });
  }
}
