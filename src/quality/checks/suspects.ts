/**
 * Passages the rules found something in, for a model to judge (ADR 0051):
 * the rule says where to look, the model whether it matters and why. Pure.
 */
import type { Diagnostic } from '../../latex/diagnostics.ts';
import type { Range } from '../../latex/source.ts';
import type { ModelTask } from '../model-checks.ts';

/** The blank-line separated block around `at`, without the space around it. */
export function blockAt(source: string, at: number): Range {
  const blank = /\r?\n[ \t]*\r?\n/g;
  let start = 0;
  let end = source.length;
  for (const m of source.matchAll(blank))
    if (m.index + m[0].length <= at) start = m.index + m[0].length;
    else {
      end = m.index;
      break;
    }
  const text = source.slice(start, end);
  return {
    start: start + (text.length - text.trimStart().length),
    end: start + text.trimEnd().length,
  };
}

/** Other passages sent along with one, and how much of each. */
const MAX_CONTEXT = 5;
const MAX_LENGTH = 1500;

export const clip = (text: string) =>
  text.length > MAX_LENGTH ? `${text.slice(0, MAX_LENGTH)}…` : text;

const tag = (name: string, text: string) => `<${name}>\n${text}\n</${name}>`;

/**
 * A task for each block with findings of these codes: the block, what the
 * rules said, and the other blocks that `related` picks out for a finding.
 */
export function suspectTasks(
  source: string,
  diagnostics: Diagnostic[],
  codes: ReadonlySet<string>,
  related: (d: Diagnostic) => number[]
): ModelTask[] {
  const blocks = new Map<number, { range: Range; found: Diagnostic[] }>();
  for (const d of diagnostics) {
    if (!codes.has(d.code)) continue;
    const range = blockAt(source, d.range.start);
    const block = blocks.get(range.start);
    if (block) block.found.push(d);
    else blocks.set(range.start, { range, found: [d] });
  }
  return [...blocks.values()].map(({ range, found }) => {
    const others = new Map<number, Range>();
    for (const at of found.flatMap(related)) {
      const other = blockAt(source, at);
      if (other.start !== range.start && others.size < MAX_CONTEXT)
        others.set(other.start, other);
    }
    const text = source.slice(range.start, range.end);
    const message = [
      tag('passage', text),
      tag(
        'found',
        found
          .map(
            (d) =>
              `- “${source.slice(d.range.start, d.range.end)}”: ${d.message}`
          )
          .join('\n')
      ),
      ...[...others.values()].map((o) =>
        tag('elsewhere', clip(source.slice(o.start, o.end)))
      ),
    ].join('\n\n');
    return { start: range.start, text, message, key: message };
  });
}
