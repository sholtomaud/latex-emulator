import type { CommandNode, Node, RootNode } from './ast/nodes.ts';
import { plainText } from './document/structure.ts';
import type { Range } from './source.ts';

/** A top-level part of the document, for its readiness (ADR 0050). */
export interface Section {
  title: string;
  range: Range;
}

/** The mandatory argument's words: a heading's title. */
export function headingTitle(n: CommandNode): string {
  const arg = n.args.find((a) => !a.optional);
  return plainText(arg?.children ?? [])
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * The document cut at its top-level headings: \chapter where there is one,
 * else \section. What comes before the first (the preamble, the title, the
 * abstract) is “Front matter”; a document without headings is one part.
 * The parts cover the whole source.
 */
export function documentSections(root: RootNode, source: string): Section[] {
  const headings: CommandNode[] = [];
  const walk = (nodes: Node[]) => {
    for (const n of nodes)
      if (n.kind === 'command' && /^(chapter|section)$/.test(n.name))
        headings.push(n);
      else if (n.kind === 'environment' && !n.mathMode) walk(n.children);
  };
  walk(root.children);
  const top = headings.some((h) => h.name === 'chapter')
    ? headings.filter((h) => h.name === 'chapter')
    : headings;
  if (!top.length)
    return [{ title: 'Document', range: { start: 0, end: source.length } }];
  return [
    { title: 'Front matter', range: { start: 0, end: top[0].range.start } },
    ...top.map((h, i) => ({
      title: headingTitle(h) || 'Untitled section',
      range: {
        start: h.range.start,
        end: top[i + 1]?.range.start ?? source.length,
      },
    })),
  ];
}
