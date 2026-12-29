/**
 * Extensions' tools beside the assistant's own (ADR 0025, ADR 0069). Pure.
 */
import { validate } from '../../zotero-plugin/src/validate.ts';
import type { LoopTools } from '../assistant/run-tools.ts';
import type { ExtensionsController } from './controller.ts';

const MAX_ANSWER = 100_000;

/** The assistant's tools with those of the extensions that are on. */
export function withTools(
  own: LoopTools,
  extensions: Pick<ExtensionsController, 'tools' | 'toolNamed' | 'tool'>,
  mayRead: () => boolean
): LoopTools {
  return {
    definitions: () => [...own.definitions(), ...extensions.tools(mayRead())],
    async run(call) {
      const found = extensions.toolNamed(call.name, mayRead());
      if (!found) return own.run(call);
      const { manifest, tool } = found;
      const problems = validate(tool.input, call.input);
      if (problems.length)
        return {
          content: `Invalid arguments: ${problems.join('; ')}.`,
          isError: true,
        };
      try {
        const value = await extensions.tool(manifest, tool.name, call.input);
        const content =
          typeof value === 'string'
            ? value
            : (JSON.stringify(value) ?? 'Done.');
        return { content: content.slice(0, MAX_ANSWER) };
      } catch (e) {
        return {
          content: `That failed: ${e instanceof Error ? e.message : String(e)}`,
          isError: true,
        };
      }
    },
  };
}
