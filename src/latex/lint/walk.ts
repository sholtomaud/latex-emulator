import type { Node, RootNode } from '../ast/nodes.ts';

/** Every node below `root`, depth first in source order, arguments included. */
export function walkAll(root: RootNode, visit: (node: Node) => void): void {
  const go = (nodes: Node[]) => {
    for (const n of nodes) {
      visit(n);
      if (n.kind === 'command' || n.kind === 'environment')
        for (const a of n.args) go(a.children);
      if ('children' in n) go(n.children);
    }
  };
  go(root.children);
}
