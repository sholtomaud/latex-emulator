/**
 * The commands' methods as TypeScript, from the schemas that check their
 * arguments (#77), so the published declarations can't drift from what the
 * components accept. `npm run embed:types` writes it into api.ts. Pure.
 */
import type { Command } from '../commands/command.ts';
import type { Schema } from '../../zotero-plugin/src/validate.ts';
import { methodName } from './embed-commands.ts';

/** What each command resolves to: the types written in api.ts. */
const RESULTS: Record<string, string> = {
  get_outline: 'LatexOutline',
  get_node: 'LatexNode',
  check: 'LatexCheck',
  propose_edit: 'LatexEditResult',
  apply_edit: 'LatexEditResult',
  add_reference: 'LatexAddReferenceResult',
};

type Declared = Pick<Command, 'name' | 'description' | 'input'>;

/** A doc comment, wrapped: nothing else would wrap it. */
function comment(text: string): string {
  const lines = text
    .replaceAll('*/', '')
    .match(/\S(?:.{0,70}\S)?(?=\s|$)/g) ?? [''];
  return lines.length === 1
    ? `/** ${lines[0]} */`
    : ['/**', ...lines.map((l) => ` * ${l}`), ' */'].join('\n');
}

function typeOf(s: Schema): string {
  switch (s.type) {
    case 'string':
      return s.enum ? s.enum.map((v) => JSON.stringify(v)).join(' | ') : s.type;
    case 'integer':
      return 'number';
    case 'boolean':
      return s.type;
    case 'array':
      return `(${typeOf(s.items)})[]`;
    case 'object':
      return `{\n${Object.entries(s.properties)
        .map(
          ([name, p]) =>
            `${p.description ? `${comment(p.description)}\n` : ''}${name}${s.required?.includes(name) ? '' : '?'}: ${typeOf(p)};`
        )
        .join('\n')}\n}`;
  }
}

export function declareCommands(commands: readonly Declared[]): string {
  // The descriptions name commands as agents call them.
  const named = (text: string) =>
    commands.reduce((t, c) => t.replaceAll(c.name, methodName(c.name)), text);
  const methods = commands.map((c) => {
    const result = RESULTS[c.name];
    if (!result) throw new Error(`Say what ${c.name} resolves to.`);
    const { properties, required = [] } = c.input;
    const args = Object.keys(properties).length
      ? `args${required.length ? '' : '?'}: ${named(typeOf(c.input))}`
      : '';
    return `${comment(named(c.description))}\n${methodName(c.name)}(${args}): Promise<${result}>;`;
  });
  return `/** The commands: each rejects with a LatexCommandError when it can't be done. */
export interface LatexCommands {
${methods.join('\n')}
}`;
}

const REGION = /(\/\/ #region commands:.*\n)[^]*?(\/\/ #endregion)/;

/** api.ts with its generated part made again. */
export function withCommands(api: string, commands: readonly Declared[]) {
  if (!REGION.test(api)) throw new Error('api.ts has no commands region.');
  return api.replace(
    REGION,
    (_, start: string, end: string) =>
      `${start}${declareCommands(commands)}\n${end}`
  );
}
