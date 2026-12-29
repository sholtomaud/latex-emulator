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
const MAX_LENGTH = 3000;

export const clip = (text: string, max = MAX_LENGTH) =>
  text.length > max ? `${text.slice(0, max)}…` : text;

const tag = (name: string, text: string) => `<${name}>\n${text}\n</${name}>`;

/**
 * A task for each block with findings of these codes, or at one of `also`:
 * the block, what the rules said, and the other blocks that `related` picks
 * out for it.
 */
export function passageTasks(
  source: string,
  diagnostics: Diagnostic[],
  codes: ReadonlySet<string>,
  related: (block: Range, found: Diagnostic[]) => number[],
  also: number[] = []
): ModelTask[] {
  const blocks = new Map<number, { range: Range; found: Diagnostic[] }>();
  const block = (at: number) => {
    const range = blockAt(source, at);
    const known = blocks.get(range.start) ?? { range, found: [] };
    blocks.set(range.start, known);
    return known;
  };
  for (const d of diagnostics)
    if (codes.has(d.code)) block(d.range.start).found.push(d);
  also.forEach(block);
  const ordered = [...blocks.values()].sort(
    (a, b) => a.range.start - b.range.start
  );
  return ordered.map(({ range, found }) => {
    const others = new Map<number, Range>();
    for (const at of related(range, found)) {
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
          .join('\n') || 'Nothing.'
      ),
      ...[...others.values()].map((o) =>
        tag('elsewhere', clip(source.slice(o.start, o.end)))
      ),
    ].join('\n\n');
    return { start: range.start, text, message, key: message };
  });
}
