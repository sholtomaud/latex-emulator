/**
 * What the app and the local bridge say to each other (ADR 0055). The app
 * updates itself, while the bridge is a file the author downloaded once, so
 * changes here must keep an older bridge working: add, never rename. Pure;
 * both sides import it.
 */
import type { CommandResult } from '../commands/command.ts';

export const BRIDGE_VERSION = '1.1.0';
/** Unassigned by IANA, next to Zotero's 23119. */
export const BRIDGE_PORT = 23130;
export const APP_PATH = '/app';
export const MCP_PATH = '/mcp';
export const bridgeUrl = (path: string, port = BRIDGE_PORT) =>
  `http://127.0.0.1:${port}${path}`;

/** A command as MCP describes a tool. */
export interface McpTool {
  name: string;
  title: string;
  description: string;
  inputSchema: object;
  annotations: {
    readOnlyHint: boolean;
    destructiveHint: boolean;
    openWorldHint: boolean;
  };
}

/** An agent's call, on its way to the app. */
export interface BridgeCall {
  id: string;
  agentId: string;
  name: string;
  args: unknown;
}

/** What the app posts to APP_PATH; all but `pair` with its token. */
export type AppRequest =
  | {
      do: 'pair';
      code: string;
      /** Agents the app added when it was connected before: still its own. */
      agents: string[];
    }
  | {
      /** Answered when an agent calls, or empty after a while. */
      do: 'poll';
      tab: string;
      /** When the author last used this tab: calls go to the latest. */
      active: number;
      /** With a tab's first poll; kept for agents that ask before the next. */
      tools?: McpTool[];
      /** Answer at once: the app wants to know whether we are here. */
      hello?: boolean;
    }
  | { do: 'active'; tab: string; active: number }
  | { do: 'result'; id: string; result: CommandResult }
  | { do: 'add-agent'; name: string }
  | { do: 'remove-agent'; id: string }
  /** The key this site keeps in the system's keychain; since 1.1.0. */
  | { do: 'keychain-key'; create: boolean };

export interface PairReply {
  token: string;
}
export interface PollReply {
  version: string;
  calls: BridgeCall[];
  /** It can reach the system's keychain; since 1.1.0. */
  keychain?: boolean;
}
export interface KeychainReply {
  /** In base64; null when there is none and none was to be made. */
  key: string | null;
}
export interface AgentReply {
  id: string;
  token: string;
}
export interface ErrorReply {
  error: string;
}
