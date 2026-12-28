import type { Node } from '../latex/ast/nodes.ts';
import { keyText } from '../latex/ast/to-latex.ts';
import { alignmentRows } from '../latex/math/mathml.ts';
import { parse } from '../latex/parser/parser.ts';
import type { Range } from '../latex/source.ts';
import { walk } from '../render/bibliography.ts';
import type { Finding } from '../submission/finding.ts';
import { outline, sectionEnd } from '../submission/outline.ts';
import type { DocSection } from '../submission/outline.ts';
import { textOf } from '../submission/text.ts';

/**
 * The compliance matrix as it stands in the document (ADR 0072): a table
 * whose rows name, with \ref, the place that answers each requirement. An
 * answer is there when its \label is. Pure.
 */
export const MATRIX = /compliance matrix|statement of compliance/i;

export interface MatrixRow {
  id: string;
  text: string;
  kind: 'must' | 'should';
  /** The label the answer carries. */
  key: string;
  answered: boolean;
  /** There is more there than a template's [brackets]. */
  written: boolean;
  /** The row's \ref. */
  range: Range;
}

export function readMatrix(source: string): MatrixRow[] {
  const { sections } = outline(source);
  const section = sections.find((s) => MATRIX.test(s.title));
  if (!section) return [];
  /** Each label, and whether the section it is in says anything. */
  const labels = new Map<string, boolean>();
  walk(parse(source).root.children, (n) => {
    if (n.kind === 'command' && n.name === 'label')
      labels.set(
        keyText(n.args[0]?.children ?? []).trim(),
        !isEmpty(
          sections.findLast(
            (s) =>
              s.range.start <= n.range.start && n.range.start <= sectionEnd(s)
          )
        )
      );
  });
  const rows: MatrixRow[] = [];
  walk(section.nodes, (n) => {
    if (n.kind !== 'environment' || n.name !== 'tabular') return;
    for (const { cells } of alignmentRows(n.children)) {
      const ref = cells
        .flat()
        .find(
          (c): c is Node & { kind: 'command' } =>
            c.kind === 'command' && c.name === 'ref'
        );
      if (!ref) continue;
      const key = keyText(ref.args[0]?.children ?? []).trim();
      const [id = '', text = '', ...rest] = cells.map(textOf);
      rows.push({
        id,
        text,
        kind: rest.some((c) => /^should$/i.test(c)) ? 'should' : 'must',
        key,
        answered: labels.has(key),
        written: labels.get(key) ?? false,
        range: ref.range,
      });
    }
  });
  return rows;
}

const isEmpty = (section: DocSection | undefined) =>
  !!section && /^(\[[^\]]*\])?$/.test(textOf(section.nodes));

export function complianceFindings(source: string): Finding[] {
  const rows = readMatrix(source);
  if (!rows.length) return [];
  const open = rows.filter((r) => !r.answered);
  const unwritten = rows.filter((r) => r.answered && !r.written);
  return [
    ...open.map((r): Finding => ({
      severity: r.kind === 'must' ? 'error' : 'warning',
      code: 'pack/unanswered',
      message: `Nothing answers requirement ${r.id}, “${shorten(r.text)}”. Put \\label{${r.key}} under the heading that does.`,
      range: r.range,
    })),
    ...(unwritten.length
      ? [
          {
            severity: 'warning',
            code: 'pack/unwritten',
            message: `These requirements have a place for an answer, and nothing in it: ${unwritten.map((r) => r.id).join(', ')}.`,
            range: unwritten[0].range,
          } satisfies Finding,
        ]
      : []),
    {
      severity: 'info',
      code: 'pack/compliance',
      message: `${rows.filter((r) => r.written).length} of ${rows.length} requirements in the compliance matrix have an answer.`,
    },
  ];
}

const shorten = (text: string) =>
  text.length <= 80 ? text : `${text.slice(0, 80).replace(/\s+\S*$/, '')}…`;
