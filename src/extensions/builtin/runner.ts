/**
 * The app's own extensions (ADR 0069) use the same interface as anyone's,
 * but are part of the app's code, so they run in the page. Pure.
 */
import type { Runner } from '../controller.ts';
import type { ExtensionDocument, Kind } from '../protocol.ts';

type Command = (document: ExtensionDocument | null) => unknown;

export function builtinRunner(commands: Record<string, Command>): Runner {
  return {
    ready: Promise.resolve({
      checker: [],
      command: Object.keys(commands),
      tool: [],
    }),
    run: async (_kind: Kind, name, input) =>
      commands[name](input as ExtensionDocument | null),
    close() {},
  };
}
