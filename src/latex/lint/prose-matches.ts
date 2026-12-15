import type { RootNode, TextNode } from '../ast/nodes.ts';
import { proseRuns } from './prose.ts';

/** Every match of `pattern` (global) in the prose's text, with its offsets. */
export function proseMatches(
  root: RootNode,
  source: string,
  pattern: RegExp
): { start: number; end: number; text: string; node: TextNode }[] {
  const out: { start: number; end: number; text: string; node: TextNode }[] =
    [];
  for (const run of proseRuns(root))
    for (const node of run) {
      if (node.kind !== 'text') continue;
      const text = source.slice(node.range.start, node.range.end);
      for (const m of text.matchAll(pattern)) {
        const start = node.range.start + m.index;
        out.push({ start, end: start + m[0].length, text: m[0], node });
      }
    }
  return out;
}
