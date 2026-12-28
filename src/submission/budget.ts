import type { Node, RootNode } from '../latex/ast/nodes.ts';
import { tables } from '../latex/lint/table-rows.ts';
import type { Finding } from './finding.ts';
import { number } from './finding.ts';
import { outline, sectionEnd } from './outline.ts';
import { textOf } from './text.ts';

/**
 * Help with a budget justification (ADR 0049): every row of the section's
 * budget table that costs something should be explained in its text. The
 * sums themselves are the lint rules' (table-total.ts). Pure.
 */

const TOTAL = /\b(sub-?)?totals?\b|\bsum\b/i;
/** Words that say nothing about which cost is meant. */
const COMMON = /^(other|direct|indirect|costs?|and|the|for|of|total|item)$/i;

export function budgetFindings(section: RegExp, source: string): Finding[] {
  const budget = outline(source).sections.find((s) => section.test(s.title));
  if (!budget) return [];
  const rows = tables({ children: budget.nodes } as RootNode).flat();
  if (!rows.length)
    return [
      {
        severity: 'info',
        code: 'pack/budget',
        message: `Put the costs in a table under “${budget.title}”, one row each, and this report will check that the text explains every one.`,
        range: budget.range,
      },
    ];
  const text = textOf(withoutTables(budget.nodes)).toLowerCase();
  const at = sectionEnd(budget);
  return rows.flatMap((row): Finding[] => {
    const name = row[0]?.number ? '' : (row[0]?.text ?? '').trim();
    const costs = row.slice(1).flatMap((c) => c?.number?.value ?? []);
    // A table with a total column holds the sum already: the largest is it.
    const cost = Math.max(0, ...costs);
    if (!name || !cost || TOTAL.test(name) || explains(text, name)) return [];
    return [
      {
        severity: 'warning',
        code: 'pack/budget',
        message: `“${name}” costs ${number(cost)} in the budget table, and the text doesn’t say why.`,
        range: budget.range,
        fix: {
          title: 'Start it',
          edit: {
            start: at,
            end: at,
            text: `\n\n\\paragraph{${escape(name)}}\n[Why it is needed, and how the cost was worked out.]`,
          },
        },
      },
    ];
  });
}

function explains(text: string, name: string): boolean {
  if (text.includes(name.toLowerCase())) return true;
  return name
    .toLowerCase()
    .split(/[^\p{L}]+/u)
    .filter((w) => w.length > 3 && !COMMON.test(w))
    .some((w) => text.includes(w.replace(/s$/, '')));
}

function withoutTables(nodes: Node[]): Node[] {
  return nodes.filter(
    (n) =>
      !(n.kind === 'environment' && /^(table|tabular|longtable)/.test(n.name))
  );
}

const escape = (text: string) => text.replace(/[&%#_$]/g, '\\$&');
