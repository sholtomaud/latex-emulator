import type { EnvironmentNode, Node, RootNode } from '../ast/nodes.ts';
import type { Range } from '../source.ts';
import { alignmentRows } from '../math/mathml.ts';
import { decimals, flatten, toNumber } from './flat-text.ts';
import { withoutRuleRanges } from './prose.ts';
import { walkAll } from './walk.ts';

export interface TableNumber {
  value: number;
  decimals: number;
  /** Digits from the first that isn't zero. */
  significant: number;
  percent: boolean;
  /** As written, without thousands separators. */
  text: string;
  range: Range;
}

export interface TableCell {
  text: string;
  number: TableNumber | null;
}

/** A row's cells by column; one spanned by \multicolumn has none. */
export type TableRow = (TableCell | undefined)[];

export const TABLES = new Set(['tabular', 'tabular*', 'tabularx', 'longtable']);

/** Rules between rows, which are parsed as part of the next row's first cell. */
const RULES = new Set([
  'hline',
  'cline',
  'toprule',
  'midrule',
  'bottomrule',
  'cmidrule',
  'addlinespace',
]);

const isRule = (n: Node) => n.kind === 'command' && RULES.has(n.name);

function cell(nodes: Node[]): TableCell {
  const flat = flatten(nodes);
  const text = flat.map((f) => f.text.trim()).join(' ');
  const m =
    flat.length === 1
      ? /^\s*([-−]?)((?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?|\.\d+)\s*(%?)\s*$/.exec(
          flat[0].text
        )
      : null;
  if (!m) return { text, number: null };
  const digits = m[2].replaceAll(',', '');
  const start = flat[0].text.search(/\S/);
  return {
    text,
    number: {
      value: toNumber(digits) * (m[1] ? -1 : 1),
      decimals: decimals(digits),
      significant: digits.replace('.', '').replace(/^0+/, '').length,
      percent: m[3] === '%',
      text: `${m[1] && '-'}${digits}${m[3]}`,
      range: flat[0].range(start, flat[0].text.trimEnd().length),
    },
  };
}

const cache = new WeakMap<EnvironmentNode, TableRow[]>();

/** A table's rows that have something in them, read once. */
export function tableRows(table: EnvironmentNode): TableRow[] {
  const known = cache.get(table);
  if (known) return known;
  const rows = alignmentRows(table.children)
    .map(({ cells }) => {
      const row: TableRow = [];
      for (const nodes of cells) {
        const content = withoutRuleRanges(nodes).filter((n) => !isRule(n));
        const span = content.find(
          (n) => n.kind === 'command' && n.name === 'multicolumn'
        );
        if (span?.kind !== 'command') {
          row.push(cell(content));
          continue;
        }
        const [count, , body] = span.args.filter((a) => !a.optional);
        row.push(cell(body?.children ?? []));
        const columns = Number(cell(count?.children ?? []).text);
        for (let i = 1; i < columns; i++) row.push(undefined);
      }
      return row;
    })
    .filter((row) => row.some((c) => c?.text));
  cache.set(table, rows);
  return rows;
}

/** Every table's rows that have something in them. */
export function tables(root: RootNode): TableRow[][] {
  const out: TableRow[][] = [];
  walkAll(root, (n) => {
    if (n.kind === 'environment' && TABLES.has(n.name)) out.push(tableRows(n));
  });
  return out;
}

export const columnCount = (table: TableRow[]): number =>
  Math.max(0, ...table.map((r) => r.length));

/**
 * A column's numbers below its heading, or null when something else (a
 * gap, a dash, a word) is among them.
 */
export function columnNumbers(
  table: TableRow[],
  column: number
): TableNumber[] | null {
  const cells = table.map((r) => r[column]?.number ?? null);
  const first = cells.findIndex((c) => c !== null);
  if (first < 0) return null;
  const numbers = cells.slice(first).filter((c) => c !== null);
  return numbers.length === cells.length - first ? numbers : null;
}
