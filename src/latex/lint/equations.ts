import type { CommandNode, Node, RootNode } from '../ast/nodes.ts';
import type { TextEdit } from '../diagnostics.ts';
import { walkAll } from './walk.ts';

export interface EquationLabel {
  key: string;
  label: CommandNode;
  /** Whether its row gets a number or a \tag. */
  numbered: boolean;
  /** The edits that number it, when it isn't. */
  number: TextEdit[];
}

/** Environments that number each row, or the whole equation (amsmath). */
const PER_ROW = new Set(['align', 'gather']);
const WHOLE = new Set(['equation', 'multline']);

/** The key of a \label. */
function labelKey(n: CommandNode, source: string): string {
  const arg = n.args.find((a) => !a.optional);
  return arg
    ? source
        .slice(arg.range.start, arg.range.end)
        .replace(/^\{|\}$/g, '')
        .trim()
    : '';
}

const isCommand = (n: Node, ...names: string[]): n is CommandNode =>
  n.kind === 'command' && names.includes(n.name);

/** Replace what a formula opens and closes with. */
function delimiters(
  n: Node,
  source: string,
  [open, close]: [string, string],
  [newOpen, newClose]: [string, string]
): TextEdit[] {
  const { start, end } = n.range;
  if (!source.startsWith(open, start) || !source.endsWith(close, end))
    return [];
  return [
    { range: { start, end: start + open.length }, text: newOpen },
    { range: { start: end - close.length, end }, text: newClose },
  ];
}

const tags = (name: string): [string, string] => [
  `\\begin{${name}}`,
  `\\end{${name}}`,
];

/** Every \label in a displayed equation. */
export function equationLabels(
  root: RootNode,
  source: string
): EquationLabel[] {
  const out: EquationLabel[] = [];
  walkAll(root, (n) => {
    let star = true;
    let rows: Node[][];
    let edits: TextEdit[];
    if (n.kind === 'math' && n.display) {
      rows = [n.children];
      const close = n.delimiter === '$$' ? '$$' : '\\]';
      edits = delimiters(n, source, [n.delimiter, close], tags('equation'));
    } else if (n.kind === 'environment') {
      const name = n.name.replace(/\*$/, '');
      if (!PER_ROW.has(name) && !WHOLE.has(name)) return;
      star = name !== n.name;
      rows = [[]];
      for (const c of n.children)
        if (PER_ROW.has(name) && isCommand(c, '\\', 'cr')) rows.push([]);
        else rows.at(-1)!.push(c);
      edits = star ? delimiters(n, source, tags(n.name), tags(name)) : [];
    } else return;

    for (const row of rows) {
      const off = row.filter((c) => isCommand(c, 'nonumber', 'notag'));
      const numbered =
        row.some((c) => isCommand(c, 'tag', 'tag*')) || (!star && !off.length);
      for (const c of row)
        if (isCommand(c, 'label'))
          out.push({
            key: labelKey(c, source),
            label: c,
            numbered,
            number: [
              ...edits,
              ...off.map((o) => ({ range: o.range, text: '' })),
            ],
          });
    }
  });
  return out.filter((e) => e.key);
}

/** The keys that commands accepted by `named` name in their arguments. */
export function namedKeys(
  root: RootNode,
  source: string,
  named: (command: string) => boolean
): Set<string> {
  const keys = new Set<string>();
  walkAll(root, (n) => {
    if (n.kind !== 'command' || !named(n.name)) return;
    for (const a of n.args)
      for (const key of source
        .slice(a.range.start, a.range.end)
        .replace(/^[{[]|[}\]]$/g, '')
        .split(','))
        keys.add(key.trim());
  });
  return keys;
}
