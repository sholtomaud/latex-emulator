import type { EnvironmentNode, RootNode } from '../../ast/nodes.ts';
import type { Diagnostic } from '../../diagnostics.ts';
import type { LintRule } from '../types.ts';
import { decimals, flatDocument, halfUnit, toNumber } from '../flat-text.ts';
import {
  TABLES,
  columnCount,
  tableRows,
  type TableNumber,
  type TableRow,
} from '../table-rows.ts';
import { unitAt, unitIn, type Unit } from '../units.ts';
import { walkAll } from '../walk.ts';

interface Cell {
  number: TableNumber;
  row: string;
  column: string;
  /** From the heading: “Mass (kg)”. */
  unit: Unit | null;
}

/** The numbers of the tables in a float with this \label. */
interface LabelledTable {
  cells: Cell[];
  /** The table has one column of numbers, so it needs no naming. */
  oneColumn: boolean;
}

const FLOATS = new Set(['table', 'table*']);

function labelled(root: RootNode, source: string): Map<string, LabelledTable> {
  const out = new Map<string, LabelledTable>();
  walkAll(root, (float) => {
    if (float.kind !== 'environment' || !FLOATS.has(float.name)) return;
    const body = source.slice(float.range.start, float.range.end);
    const keys = [...body.matchAll(/\\label\s*\{([^}]*)\}/g)].map((m) => m[1]);
    if (!keys.length) return;
    const tables: EnvironmentNode[] = [];
    const find = (nodes: EnvironmentNode['children']) => {
      for (const n of nodes)
        if (n.kind === 'environment' && TABLES.has(n.name)) tables.push(n);
        else if (n.kind === 'environment' || n.kind === 'group')
          find(n.children);
    };
    find(float.children);
    const found = tables.map((t) => cellsOf(tableRows(t)));
    const table = {
      cells: found.flatMap((f) => f.cells),
      oneColumn: found.length === 1 && found[0].columns === 1,
    };
    for (const key of keys) out.set(key.trim(), table);
  });
  return out;
}

function cellsOf(rows: TableRow[]): { cells: Cell[]; columns: number } {
  const first = rows.findIndex((r) => r.slice(1).some((c) => c?.number));
  const cells: Cell[] = [];
  const columns = new Set<number>();
  if (first < 0) return { cells, columns: 0 };
  for (let column = 1; column < columnCount(rows); column++) {
    const heading =
      rows
        .slice(0, first)
        .map((r) => r[column]?.text)
        .findLast(Boolean) ?? '';
    const unit = unitIn(/\(([^()]*)\)\s*$/.exec(heading)?.[1].trim() ?? '');
    for (const row of rows.slice(first)) {
      const number = row[column]?.number;
      if (!number) continue;
      columns.add(column);
      cells.push({
        number,
        row: row[0]?.text ?? '',
        column: heading.replace(/\s*\([^()]*\)\s*$/, ''),
        unit,
      });
    }
  }
  return { cells, columns: columns.size };
}

/**
 * The sentence works something out from the table, or is about something
 * else as well: its numbers needn't be in it.
 */
const DERIVED =
  /\b(?:increas|decreas|differ|chang|higher|lower|more|less|fewer|greater|reduc|improv|gain|drop|r[io]se|fell|fall|times|twice|half|double|fold|ratio|sum|total|average|mean|median|overall|combined|compared|than|between|from|by|about|around|approximately|nearly|almost|over|under|threshold|set|limit)/i;

/** Decimals, or whole numbers long enough to be recognised. */
const NUMBER =
  /(?<![\p{L}\p{N}.,=<>≤≥±/-])(?:\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+\.\d+|\d{3,})(?![\p{L}\p{N}/]|[.,]\d)/gu;

const words = (s: string) => s.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];

/** Every word of `label` is in the sentence, and one is a real word. */
function names(sentence: Set<string>, label: string): boolean {
  const list = words(label);
  return (
    list.some((w) => /\p{L}{3}/u.test(w)) && list.every((w) => sentence.has(w))
  );
}

/** The cell, rounded as the text gives it. */
const agrees = (cell: TableNumber, value: number, places: number) =>
  [1, 100, 0.01].some(
    (k) => Math.abs(cell.value * k - value) <= halfUnit(places) + 1e-9
  );

/** Two neighbouring digits swapped, or one digit different. */
function slip(a: string, b: string): boolean {
  if (a.length !== b.length || a.indexOf('.') !== b.indexOf('.')) return false;
  const [x, y] = [a.replace(/\D/g, ''), b.replace(/\D/g, '')];
  if (x.length < 3) return false;
  const off = [...x].flatMap((c, i) => (c === y[i] ? [] : [i]));
  const [i, j] = off;
  return (
    off.length === 1 ||
    (off.length === 2 && j === i + 1 && x[i] === y[j] && x[j] === y[i])
  );
}

const SENTENCE = /[^.!?]+(?:[.!?](?!\s|$)[^.!?]*)*[.!?]?/g;

/**
 * A number the text takes from a table that isn't the table's (#61). Only
 * sentences that refer to one table are read, and a number is reported only
 * when the sentence names the cell it should be from, or it is a slip of
 * the pen from one: 42.5 for 45.2.
 */
export const tableMismatch: LintRule = {
  meta: {
    code: 'lint/table-mismatch',
    severity: 'warning',
    description: 'A number quoted from a table should be the table’s.',
  },
  check(root, { source }) {
    const tables = labelled(root, source);
    if (!tables.size) return [];
    const out: Diagnostic[] = [];
    for (const flat of flatDocument(root)) {
      const all = flat.range(0, flat.text.length);
      if (!source.slice(all.start, all.end).includes('ref{')) continue;
      for (const s of flat.text.matchAll(SENTENCE)) {
        const { start, end } = flat.range(s.index, s.index + s[0].length);
        const keys = [
          ...source
            .slice(start, end)
            .matchAll(/\\(?:auto|c|C)?ref\{([^}]*)\}/g),
        ].map((m) => m[1].trim());
        const table = keys.length === 1 ? tables.get(keys[0]) : undefined;
        if (!table?.cells.length || DERIVED.test(s[0])) continue;
        const said = new Set(words(s[0]));
        const numbers = [...s[0].matchAll(NUMBER)];
        for (const m of numbers) {
          const value = toNumber(m[0]);
          const places = decimals(m[0]);
          const at = s.index + m.index;
          const rest = flat.text.slice(at + m[0].length);
          const report = (message: string, to = at + m[0].length) =>
            out.push({
              range: flat.range(at, to),
              severity: this.meta.severity,
              code: this.meta.code,
              message,
              source: 'lint',
            });
          const same = table.cells.filter((c) =>
            agrees(c.number, value, places)
          );
          if (same.length) {
            // The right number: with the right unit?
            const gap = /^\s*/.exec(rest)![0].length;
            const unit = unitAt(rest, gap);
            const [cell] = same;
            if (
              unit &&
              cell.unit &&
              same.length === 1 &&
              unit.id !== cell.unit.id
            )
              report(
                `The table gives this in ${headingUnit(cell.unit)}, not ${rest.slice(gap, unit.end)}.`,
                at + m[0].length + unit.end
              );
            continue;
          }
          const inRow = table.cells.filter((c) => names(said, c.row));
          const named = inRow.filter(
            (c) => table.oneColumn || names(said, c.column)
          );
          const digits = m[0].replaceAll(',', '');
          const slips = inRow.filter((c) =>
            slip(c.number.text.replace(/%$/, ''), digits)
          );
          const cell =
            named.length === 1 && numbers.length === 1
              ? named[0]
              : slips.length === 1
                ? slips[0]
                : null;
          if (cell)
            report(
              `The table has ${cell.number.text} for ${[cell.row, cell.column].filter(Boolean).join(', ')}, not ${m[0]}.`
            );
        }
      }
    }
    return out;
  },
};

const headingUnit = (u: Unit) => u.tokens.map((t) => t.form).join(' ');
