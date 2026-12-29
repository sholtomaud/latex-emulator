/**
 * The app's side of the local bridge (ADR 0055): pair, wait for agents'
 * calls, run them and send back the results. `fetch` and the clock are
 * passed in, so this is tested in Node against the real bridge.
 */
import { COMMANDS } from '../commands/commands.ts';
import type { Command, CommandResult } from '../commands/command.ts';
import { APP_PATH, bridgeUrl } from './protocol.ts';
import type {
  AgentReply,
  ErrorReply,
  KeychainReply,
  AppRequest,
  McpTool,
  PairReply,
  PollReply,
} from './protocol.ts';

export type BridgeStatus =
  | { state: 'off' }
  | { state: 'connecting' }
  | { state: 'connected'; version: string; keychain: boolean }
  /** Paired, but the bridge isn't running. */
  | { state: 'waiting' }
  /** It no longer knows this app. */
  | { state: 'forgotten' };

export type PairFailure = 'not-running' | 'wrong-code' | 'locked' | 'refused';

export interface BridgeClientDeps {
  fetch: typeof fetch;
  url?: string;
  tab: string;
  call(agentId: string, name: string, args: unknown): Promise<CommandResult>;
  status(status: BridgeStatus): void;
  now(): number;
  /** In milliseconds; doubles up to 30 times as long. */
  retry?: number;
}

export const mcpTool = (c: Command): McpTool => ({
  name: c.name,
  title: c.title,
  description: c.description,
  inputSchema: c.input,
  annotations: {
    readOnlyHint: c.access === 'read',
    destructiveHint: c.access === 'edit',
    openWorldHint: c.on === 'library',
  },
});

class Refused extends Error {
  status: number;
  constructor(status: number, why = '') {
    super(why || `The bridge answered ${status}.`);
    this.status = status;
  }
}

export class BridgeClient {
  private deps: BridgeClientDeps;
  private token = '';
  /** Aborts everything when disconnected. */
  private running: AbortController | null = null;
  private active: number;

  constructor(deps: BridgeClientDeps) {
    this.deps = deps;
    this.active = deps.now();
  }

  private async post<T>(
    body: AppRequest,
    token = this.token,
    signal?: AbortSignal
  ): Promise<T> {
    const { fetch } = this.deps;
    const res = await fetch(this.deps.url ?? bridgeUrl(APP_PATH), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify(body),
      signal,
    });
    if (!res.ok) {
      const said = await (res.json() as Promise<ErrorReply>).catch(() => null);
      throw new Refused(res.status, said?.error);
    }
    return (await res.json()) as T;
  }

  /** Swap the code from the terminal for a token. */
  async pair(
    code: string,
    agents: string[]
  ): Promise<{ ok: true; token: string } | { ok: false; why: PairFailure }> {
    try {
      const { token } = await this.post<PairReply>(
        { do: 'pair', code, agents },
        ''
      );
      return { ok: true, token };
    } catch (e) {
      const status = e instanceof Refused ? e.status : 0;
      return {
        ok: false,
        why:
          status === 0
            ? 'not-running'
            : status === 403
              ? 'wrong-code'
              : status === 429
                ? 'locked'
                : 'refused',
      };
    }
  }

  /** The token in use, or ''. */
  get connectedWith(): string {
    return this.token;
  }

  /** Take agents' calls until disconnected. */
  connect(token: string) {
    this.running?.abort();
    this.token = token;
    this.running = new AbortController();
    this.deps.status({ state: 'connecting' });
    void this.listen(this.running.signal);
  }

  disconnect() {
    this.running?.abort();
    this.running = null;
    this.token = '';
    this.deps.status({ state: 'off' });
  }

  /** The author is using this tab: calls come here, not to another one. */
  touch() {
    this.active = this.deps.now();
    if (this.running)
      void this.post({
        do: 'active',
        tab: this.deps.tab,
        active: this.active,
      }).catch(() => {});
  }

  async addAgent(name: string): Promise<AgentReply | null> {
    return this.post<AgentReply>({ do: 'add-agent', name }).catch(() => null);
  }

  /** This site's key in the system's keychain; rejects saying why not. */
  async keychainKey(create: boolean): Promise<string | null> {
    if (!this.token) throw new Error('The bridge isn’t connected.');
    return (await this.post<KeychainReply>({ do: 'keychain-key', create })).key;
  }

  /** The app refuses a removed agent anyway, so this may fail quietly. */
  async removeAgent(id: string): Promise<void> {
    await this.post({ do: 'remove-agent', id }).catch(() => {});
  }

  private async listen(signal: AbortSignal) {
    const first = this.deps.retry ?? 1000;
    let wait = first;
    let greet = true;
    while (!signal.aborted) {
      try {
        const { version, calls, keychain } = await this.post<PollReply>(
          {
            do: 'poll',
            tab: this.deps.tab,
            active: this.active,
            // The first poll is answered at once, so the status shows.
            ...(greet ? { tools: COMMANDS.map(mcpTool), hello: true } : {}),
          },
          this.token,
          signal
        );
        if (signal.aborted) return;
        if (greet)
          this.deps.status({
            state: 'connected',
            version,
            keychain: !!keychain,
          });
        greet = false;
        wait = first;
        for (const { id, agentId, name, args } of calls)
          void this.deps
            .call(agentId, name, args)
            .catch((e): CommandResult => ({
              ok: false,
              code: 'failed',
              message: e instanceof Error ? e.message : String(e),
            }))
            .then((result) => this.post({ do: 'result', id, result }))
            .catch(() => {});
      } catch (e) {
        if (signal.aborted) return;
        if (e instanceof Refused && e.status === 401) {
          this.running = null;
          this.deps.status({ state: 'forgotten' });
          return;
        }
        greet = true;
        this.deps.status({ state: 'waiting' });
        await new Promise<void>((resolve) => {
          const timer = setTimeout(resolve, wait);
          signal.addEventListener('abort', () => {
            clearTimeout(timer);
            resolve();
          });
        });
        wait = Math.min(wait * 2, first * 30);
      }
    }
  }
}
