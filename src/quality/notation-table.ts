/**
 * The notation table (#83, ADR 0051): the symbols the text defines, with
 * what it says they are and their units, as an ordinary LaTeX table. The
 * author may edit it: updating it keeps their rows and adds what is new.
 * Pure.
 */
import type { EnvironmentNode, RootNode } from '../latex/ast/nodes.ts';
import { definitions } from '../latex/lint/definitions.ts';
import { undefinedSymbol } from '../latex/lint/rules/undefined-symbol.ts';
import { unitAt } from '../latex/lint/units.ts';
import { walkAll } from '../latex/lint/walk.ts';
import { alignmentRows } from '../latex/math/mathml.ts';
import { parse } from '../latex/parser/parser.ts';
import { documentSections } from '../latex/sections.ts';
import type { FlatEdit } from './repair.ts';

const BEGIN =
  '% Notation table (made from the text; your changes to its rows are kept)';
const END = '% End of notation table';

export interface NotationRow {
  /** LaTeX, without the dollars. */
  symbol: string;
  meaning: string;
  unit: string;
}

export interface NotationTable {
  edit: FlatEdit;
  rows: NotationRow[];
  /** Symbols in equations that the text never explains. */
  missing: string[];
}

/** The unit right after a definition, as LaTeX: “(kg m⁻²)”, “in kg,”. */
export function definedUnit(rest: string): string {
  const m = /^\s*(?:\(\s*(?:in\s+)?|(?:,?\s*measured)?\s+in\s+)/.exec(rest);
  if (!m) return '';
  const plain = rest
    .slice(m[0].length)
    .replace(/\\(?:mathrm|text|textrm)\b/g, '')
    .replace(/\\[,;: ]|~/g, ' ')
    .replace(/[${}^]/g, '');
  const unit = unitAt(plain, 0);
  if (!unit || !/^\s*(?:[.,;)]|and\b|$)/.test(plain.slice(unit.end))) return '';
  return plain
    .slice(0, unit.end)
    .replace(/\s+/g, '\\,')
    .replace(/[-−]?\d/g, (p) => `$^{${p.replace('−', '-')}}$`);
}

/** The table made before: its place and the author's rows. */
function existing(root: RootNode, source: string) {
  const start = source.indexOf(BEGIN);
  const last = source.indexOf(END, start);
  if (start < 0 || last < 0) return null;
  const end = last + END.length;
  let tabular: EnvironmentNode | undefined;
  walkAll(root, (n) => {
    if (
      n.kind === 'environment' &&
      n.name === 'tabular' &&
      n.range.start > start &&
      n.range.end < end
    )
      tabular ??= n;
  });
  const rows: NotationRow[] = [];
  for (const { cells } of alignmentRows(tabular?.children ?? [])) {
    const symbol = cells[0]?.find((n) => n.kind === 'math');
    if (symbol?.kind !== 'math') continue;
    const [meaning = '', unit = ''] = cells
      .slice(1)
      .map((c) =>
        c.length
          ? source.slice(c[0].range.start, c.at(-1)!.range.end).trim()
          : ''
      );
    rows.push({ symbol: symbol.source.trim(), meaning, unit });
  }
  return { start, end, rows };
}

const key = (symbol: string) => symbol.replace(/\s+/g, '');

/** The table to insert or update, or null when the text defines nothing. */
export function notationTable(source: string): NotationTable | null {
  const { root } = parse(source);
  const old = existing(root, source);
  const inOld = (at: number) => !!old && at >= old.start && at < old.end;
  const rows = new Map<string, NotationRow>(
    old?.rows.map((r) => [key(r.symbol), r])
  );
  for (const d of definitions(root, source)) {
    if (inOld(d.node.range.start) || rows.has(d.symbol)) continue;
    const meaning = d.phrase.replace(/^the\s+/, '');
    if (!d.complete || /[{}\\%&]/.test(meaning)) continue;
    rows.set(d.symbol, {
      symbol: d.symbol,
      meaning,
      unit: definedUnit(d.rest),
    });
  }
  if (!rows.size) return null;
  const outside = old
    ? source.slice(0, old.start) + source.slice(old.end)
    : source;
  const missing = undefinedSymbol
    .check(old ? parse(outside).root : root, { source: outside })
    .map((d) => outside.slice(d.range.start, d.range.end));
  const list = [...rows.values()];
  const units = list.some((r) => r.unit);
  const line = (...cells: string[]) =>
    `${cells.slice(0, units ? 3 : 2).join(' & ')} \\\\`;
  const text = [
    BEGIN,
    '\\begin{table}[h]',
    '\\centering',
    '\\caption{Notation}',
    `\\begin{tabular}{${units ? 'lll' : 'll'}}`,
    '\\hline',
    line('Symbol', 'Meaning', 'Unit'),
    '\\hline',
    ...list.map((r) => line(`$${r.symbol}$`, r.meaning, r.unit)),
    '\\hline',
    '\\end{tabular}',
    '\\end{table}',
    ...(missing.length
      ? [`% The text never explains: ${missing.join(', ')}`]
      : []),
    END,
  ].join('\n');
  if (old)
    return {
      edit: { start: old.start, end: old.end, text },
      rows: list,
      missing,
    };
  // Before the first section, after the title and abstract; without
  // sections, at the end of the text.
  const sections = documentSections(root, source);
  const bodyEnd = source.lastIndexOf('\\end{document}');
  const at =
    sections.length > 1
      ? sections[1].range.start
      : bodyEnd < 0
        ? source.length
        : bodyEnd;
  return {
    edit: { start: at, end: at, text: `${text}\n\n` },
    rows: list,
    missing,
  };
}
