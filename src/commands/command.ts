/**
 * What a command is (ADR 0053): one thing the app can do, with a name, a
 * JSON Schema for its arguments, and the permission it takes. The
 * assistant's tools, agents and embedding hosts all call the same ones.
 * Pure.
 */
import { validate } from '../../zotero-plugin/src/validate.ts';
import type { Schema } from '../../zotero-plugin/src/validate.ts';
import type { CommandHost, DocumentHost } from './host.ts';

/**
 * The commands' own version, for callers outside the app. Removing or
 * renaming a command or argument, or requiring a new one, raises the major
 * number; an addition raises the minor one.
 */
export const COMMANDS_VERSION = '1.1.0';

/** What a caller may do, each including the ones before it. */
export const ACCESS = ['none', 'read', 'propose', 'edit'] as const;
export type Access = (typeof ACCESS)[number];

export const allows = (granted: Access, needed: Access) =>
  ACCESS.indexOf(granted) >= ACCESS.indexOf(needed);

/** Who is calling, and what the author lets them do. */
export interface Caller {
  /** Shown with what it does; '' for the app's own assistant. */
  name: string;
  /** For the open document. */
  document: Access;
  /** For the Zotero library. */
  library: Access;
  /** What to tell it when it may not read the document. */
  denied: string;
}

export type ObjectSchema = Schema & { type: 'object' };

/** The TypeScript type of what a schema accepts. */
export type Infer<S> = S extends { type: 'string'; enum: readonly (infer E)[] }
  ? E
  : S extends { type: 'string' }
    ? string
    : S extends { type: 'integer' }
      ? number
      : S extends { type: 'boolean' }
        ? boolean
        : S extends { type: 'array'; items: infer I }
          ? Infer<I>[]
          : S extends { type: 'object'; properties: infer P }
            ? InferObject<
                P,
                S extends { required: readonly (infer R)[] } ? R : never
              >
            : never;

type InferObject<P, R> = {
  -readonly [K in keyof P as K extends R ? K : never]: Infer<P[K]>;
} & {
  -readonly [K in keyof P as K extends R ? never : K]?: Infer<P[K]>;
};

/** `H`: what it needs around it; by default, the whole app. */
export interface Command<H = CommandHost> {
  name: string;
  title: string;
  /** For the model or the person calling it. */
  description: string;
  /** Whose permission it takes: the document's or the Zotero library's. */
  on: 'document' | 'library';
  access: Exclude<Access, 'none'>;
  input: ObjectSchema;
  run(host: H, args: Record<string, unknown>, caller: Caller): Promise<unknown>;
}

/** Define a command; `run` gets its arguments typed from the schema. */
export function command<const S extends ObjectSchema>(
  c: Omit<Command, 'input' | 'run'> & {
    input: S;
    run(host: CommandHost, args: Infer<S>, caller: Caller): Promise<unknown>;
  }
): Command {
  return c as unknown as Command;
}

/** The same, for one that needs only a document: an embed has it too. */
export function documentCommand<const S extends ObjectSchema>(
  c: Omit<Command, 'input' | 'run'> & {
    input: S;
    run(host: DocumentHost, args: Infer<S>, caller: Caller): Promise<unknown>;
  }
): Command<DocumentHost> {
  return c as unknown as Command<DocumentHost>;
}

/** Why a command wasn't done; stable, for callers that act on it. */
export type FailureCode =
  | 'unknown-command'
  | 'invalid-arguments'
  | 'not-allowed'
  | 'not-found'
  /** The text changed since it was read. */
  | 'stale'
  /** Refused as it is: `message` says what to change. */
  | 'refused'
  /** Can't be done now: no document, a read-only tab, no Zotero. */
  | 'unavailable'
  | 'failed';

export class CommandError extends Error {
  code: FailureCode;
  constructor(code: FailureCode, message: string) {
    super(message);
    this.code = code;
  }
}

export type CommandResult =
  | { ok: true; value: unknown }
  | { ok: false; code: FailureCode; message: string };

const DOING: Record<Command['access'], string> = {
  read: 'read',
  propose: 'propose changes to',
  edit: 'change',
};

/** Check the caller and the arguments, then run it. Never throws. */
export async function runCommand<H = CommandHost>(
  commands: readonly Command<H>[],
  host: H,
  caller: Caller,
  name: string,
  args: unknown = {}
): Promise<CommandResult> {
  const c = commands.find((x) => x.name === name);
  if (!c)
    return {
      ok: false,
      code: 'unknown-command',
      message: `Unknown tool ${name}.`,
    };
  const granted = caller[c.on];
  if (!allows(granted, c.access))
    return {
      ok: false,
      code: 'not-allowed',
      message:
        c.on === 'document' && granted === 'none'
          ? caller.denied
          : `The author doesn’t let you ${DOING[c.access]} ${c.on === 'document' ? 'this document' : 'the Zotero library'}.`,
    };
  const problems = validate(c.input, args);
  if (problems.length)
    return {
      ok: false,
      code: 'invalid-arguments',
      message: `Invalid arguments: ${problems.join('; ')}.`,
    };
  try {
    return {
      ok: true,
      value: await c.run(host, args as Record<string, unknown>, caller),
    };
  } catch (e) {
    return e instanceof CommandError
      ? { ok: false, code: e.code, message: e.message }
      : {
          ok: false,
          code: 'failed',
          message: `That failed: ${e instanceof Error ? e.message : String(e)}`,
        };
  }
}
