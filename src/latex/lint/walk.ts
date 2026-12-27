import type { Node, RootNode } from '../ast/nodes.ts';

const cache = new WeakMap<RootNode, Node[]>();

/** Listed once for each tree: most rules read all of it. */
function allNodes(root: RootNode): Node[] {
  const known = cache.get(root);
  if (known) return known;
  const all: Node[] = [];
  const go = (nodes: Node[]) => {
    for (const n of nodes) {
      all.push(n);
      if (n.kind === 'command' || n.kind === 'environment')
        for (const a of n.args) go(a.children);
      if ('children' in n) go(n.children);
    }
  };
  go(root.children);
  cache.set(root, all);
  return all;
}

/** Every node below `root`, depth first in source order, arguments included. */
export function walkAll(root: RootNode, visit: (node: Node) => void): void {
  for (const n of allNodes(root)) visit(n);
}

/** Every list of siblings: the root's children, each argument's, each body's. */
export function walkLists(
  root: RootNode,
  visit: (nodes: readonly Node[]) => void
): void {
  visit(root.children);
  walkAll(root, (n) => {
    if (n.kind === 'command' || n.kind === 'environment')
      for (const a of n.args) visit(a.children);
    if ('children' in n) visit(n.children);
  });
}
