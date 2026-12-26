/**
 * The renderer's HTML table (src/render/render-document.ts, renderTabular)
 * as a Word table's grid. There, vertical rules and the gaps between them
 * are columns, and horizontal rules are rows; in Word both are borders of
 * the cells beside them. Pure.
 */
import type { HChild, HElement } from '../render/hnode.ts';

export type Rule = 'thin' | 'thick' | 'double';

export interface GridCell {
  align: 'left' | 'center' | 'right' | 'both';
  children: HChild[];
  /** First column and number of columns, counting only Word's. */
  col: number;
  span: number;
  borders: Partial<Record<'top' | 'bottom' | 'left' | 'right', Rule>>;
}

export interface Grid {
  columns: { /** p{…}, in pt */ width?: number }[];
  rows: GridCell[][];
}

const elements = (el: HElement) =>
  el.children.filter((c): c is HElement => typeof c !== 'string');
const classes = (el: HElement) => (el.attrs.class ?? '').split(' ');
const spanOf = (td: HElement) => Number(td.attrs.colspan ?? 1);

const ALIGN = { l: 'left', c: 'center', r: 'right', p: 'both' } as const;
/** Rows that are rules: booktabs' outer ones are heavier (booktabs.sty). */
const RULES: Record<string, Rule> = {
  hline: 'thin',
  toprule: 'thick',
  midrule: 'thin',
  bottomrule: 'thick',
  cline: 'thin',
  cmidrule: 'thin',
};

export function tableGrid(table: HElement): Grid {
  const trs = elements(table).flatMap(elements);
  const ruleOf = (tr: HElement) =>
    classes(tr).find((c) => RULES[c] !== undefined);

  // Which of the renderer's columns hold content: a cell on its own in it.
  let total = 0;
  const content = new Set<number>();
  const marks = new Set<number>();
  const widths = new Map<number, number>();
  for (const tr of trs) {
    let at = 0;
    for (const td of elements(tr)) {
      const span = spanOf(td);
      if (!ruleOf(tr) && !classes(tr).includes('hgap') && span === 1) {
        const [kind] = classes(td);
        if (kind === 'vrule' || kind === 'vgap') marks.add(at);
        else content.add(at);
        const width = /^width: ([\d.]+)pt$/.exec(td.attrs.style ?? '');
        if (width) widths.set(at, Number(width[1]));
      }
      at += span;
    }
    total = Math.max(total, at);
  }
  // Word's column for each of the renderer's; a rule has the next one's.
  const wordCol: number[] = [];
  const columns: Grid['columns'] = [];
  for (let i = 0; i < total; i++) {
    wordCol.push(columns.length);
    if (marks.has(i) && !content.has(i)) continue;
    const width = widths.get(i);
    columns.push(width === undefined ? {} : { width });
  }
  wordCol.push(columns.length);

  const rows: GridCell[][] = [];
  /** Rules waiting for the row below them. */
  let above: { from: number; to: number; rule: Rule }[] = [];
  const cover = (
    row: GridCell[],
    side: 'top' | 'bottom',
    rules: typeof above
  ) => {
    for (const r of rules)
      for (const cell of row)
        if (cell.col < r.to && cell.col + cell.span > r.from)
          cell.borders[side] = r.rule;
  };
  for (const tr of trs) {
    const rule = ruleOf(tr);
    if (classes(tr).includes('hgap')) continue;
    if (rule) {
      let at = 0;
      for (const td of elements(tr)) {
        const to = at + spanOf(td);
        // A partial rule's row has empty cells around the ruled one.
        if (elements(tr).length === 1 || classes(td).includes('rule')) {
          const next = {
            from: wordCol[at],
            to: wordCol[Math.min(to, total)],
            rule: RULES[rule],
          };
          const same = above.find(
            (r) => r.from === next.from && r.to === next.to
          );
          // \hline\hline
          if (same) same.rule = 'double';
          else above.push(next);
        }
        at = to;
      }
      continue;
    }
    const row: GridCell[] = [];
    let at = 0;
    let left: Rule | undefined;
    for (const td of elements(tr)) {
      const cls = classes(td);
      const span = spanOf(td);
      if (cls[0] === 'vrule' || cls[0] === 'vgap') {
        if (cls[0] === 'vrule') {
          const before = row.at(-1);
          left = left ? 'double' : 'thin';
          if (before) before.borders.right = left;
        }
      } else {
        const col = wordCol[at];
        row.push({
          align: ALIGN[cls[0] as keyof typeof ALIGN] ?? 'left',
          children: td.children,
          col,
          span: Math.max(1, wordCol[Math.min(at + span, total)] - col),
          borders: left ? { left } : {},
        });
        left = undefined;
      }
      at += span;
    }
    cover(row, 'top', above);
    above = [];
    rows.push(row);
  }
  if (rows.length) cover(rows.at(-1)!, 'bottom', above);
  return { columns, rows };
}
