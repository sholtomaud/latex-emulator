/**
 * Figures and tables a journal's editor would send back (#111): with no
 * caption, or that the text never refers to. Pure.
 */
import type { CommandNode, EnvironmentNode } from '../../latex/ast/nodes.ts';
import { walkAll } from '../../latex/lint/walk.ts';
import { parse } from '../../latex/parser/parser.ts';
import { plainText } from '../../latex/document/structure.ts';
import type { Range } from '../../latex/source.ts';

export interface FloatFinding {
  message: string;
  range: Range;
}

const FLOAT = /^(figure|table)\*?$/;
const REF = /^(?:auto|c|C|page|name|v|eq)?ref$/;

const argument = (c: CommandNode) =>
  plainText(c.args.find((a) => !a.optional)?.children ?? []).trim();

export function floatFindings(source: string): FloatFinding[] {
  const { root } = parse(source);
  const floats: { env: EnvironmentNode; kind: string }[] = [];
  const commands: CommandNode[] = [];
  walkAll(root, (n) => {
    if (n.kind === 'command') commands.push(n);
    else if (n.kind === 'environment') {
      const kind = FLOAT.exec(n.name)?.[1];
      if (kind) floats.push({ env: n, kind });
    }
  });
  const referred = new Set(
    commands
      .filter((c) => REF.test(c.name))
      .flatMap((c) =>
        argument(c)
          .split(',')
          .map((k) => k.trim())
      )
  );
  const numbers: Record<string, number> = {};
  return floats.flatMap(({ env, kind }) => {
    const inside = commands.filter(
      (c) => c.range.start >= env.range.start && c.range.end <= env.range.end
    );
    // The heading is what gets selected, not the whole float.
    const range = {
      start: env.range.start,
      end: env.range.start + `\\begin{${env.name}}`.length,
    };
    if (!inside.some((c) => c.name === 'caption'))
      return [{ message: `A ${kind} has no caption.`, range }];
    numbers[kind] = (numbers[kind] ?? 0) + 1;
    const labels = inside.filter((c) => c.name === 'label').map(argument);
    return labels.some((l) => referred.has(l))
      ? []
      : [
          {
            message: `The text never refers to ${kind} ${numbers[kind]}.`,
            range,
          },
        ];
  });
}
