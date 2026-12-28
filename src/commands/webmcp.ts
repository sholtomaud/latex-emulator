/**
 * The commands as WebMCP tools (ADR 0054): an agent in the browser finds
 * them on the open page. `document.modelContext` is Chrome's, in an origin
 * trial in December 2026 (developer.chrome.com/docs/ai/webmcp), so this is
 * progressive enhancement: without it, nothing happens. Only the commands
 * the author allows are registered. Pure: the browser's object is passed in.
 */
import type { Command, CommandResult } from './command.ts';

export interface WebMcpTool {
  name: string;
  description: string;
  inputSchema: Command['input'];
  annotations: {
    readOnlyHint: boolean;
    /** What it returns quotes the document, which others may have written. */
    untrustedContentHint: boolean;
    consequentialHint: boolean;
  };
  execute(args: unknown): Promise<string>;
}

/** The part of `document.modelContext` this uses (Chrome 151 and later). */
export interface ModelContext {
  registerTool(
    tool: WebMcpTool,
    options: { signal: AbortSignal }
  ): Promise<void> | void;
}

export class WebMcpTools {
  private context: ModelContext;
  private call: (name: string, args: unknown) => Promise<CommandResult>;
  private registered = new AbortController();
  private offered = '';

  constructor(
    context: ModelContext,
    call: (name: string, args: unknown) => Promise<CommandResult>
  ) {
    this.context = context;
    this.call = call;
  }

  /** Make these the page's tools, in place of the last ones. */
  offer(commands: readonly Command[]) {
    const names = commands.map((c) => c.name).join(' ');
    if (names === this.offered) return;
    this.offered = names;
    this.registered.abort();
    this.registered = new AbortController();
    const { signal } = this.registered;
    for (const c of commands) void this.register(c, signal);
  }

  private async register(c: Command, signal: AbortSignal) {
    try {
      await this.context.registerTool(
        {
          name: c.name,
          description: c.description,
          inputSchema: c.input,
          annotations: {
            readOnlyHint: c.access === 'read',
            untrustedContentHint: true,
            consequentialHint: c.access === 'edit',
          },
          execute: async (args) => {
            const r = await this.call(c.name, args);
            if (!r.ok)
              return JSON.stringify({
                error: { code: r.code, message: r.message },
              });
            return typeof r.value === 'string'
              ? r.value
              : JSON.stringify(r.value);
          },
        },
        { signal }
      );
    } catch (e) {
      // Taken back before the browser had finished, or refused.
      if (!signal.aborted) console.warn(`WebMCP: ${c.name} not offered.`, e);
    }
  }
}
