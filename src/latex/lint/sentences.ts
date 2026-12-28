import type { RootNode } from '../ast/nodes.ts';
import { flatDocument } from './flat-text.ts';
import type { FlatText } from './flat-text.ts';
import { TABLES } from './table-rows.ts';
import { walkAll } from './walk.ts';

const cache = new WeakMap<RootNode, FlatText[]>();

/** The document's running text: without the preamble and its tables' cells. */
export function flatProse(root: RootNode): FlatText[] {
  const known = cache.get(root);
  if (known) return known;
  const tables: { start: number; end: number }[] = [];
  let body = 0;
  walkAll(root, (n) => {
    if (n.kind !== 'environment') return;
    if (TABLES.has(n.name)) tables.push(n.range);
    else if (n.name === 'document') body = n.range.start;
  });
  const out = flatDocument(root).filter((f) => {
    const { start } = f.range(0, 1);
    return (
      start >= body && !tables.some((t) => start >= t.start && start < t.end)
    );
  });
  cache.set(root, out);
  return out;
}

const WORD = /[\p{L}\p{N}](?:[\p{L}\p{N}'’]|[-.,](?=[\p{L}\p{N}]))*/gu;

export const countWords = (text: string): number =>
  text.match(WORD)?.length ?? 0;
