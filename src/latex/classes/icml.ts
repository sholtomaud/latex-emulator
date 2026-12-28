import type { CommandNode, Node } from '../ast/nodes.ts';
import { keyText } from '../ast/to-latex.ts';

/**
 * The title commands of ICML's style file (ADR 0081), as its example paper
 * uses them: authors name their affiliations by key, and the affiliations
 * are printed at the foot of the first column. Pure.
 */
export interface IcmlFront {
  title: CommandNode | null;
  /** \icmltitlerunning: the title in the running head. */
  running: Node[] | null;
  authors: { name: Node[]; keys: string[]; node: CommandNode }[];
  /** \icmlsetsymbol{equal}{*}. */
  symbols: Map<string, Node[]>;
  /** In the order they are written. */
  affiliations: { key: string; text: Node[]; node: CommandNode }[];
  corresponding: { name: Node[]; email: Node[]; node: CommandNode }[];
  keywords: Node[] | null;
}

export function icmlFront(nodes: Node[]): IcmlFront {
  const out: IcmlFront = {
    title: null,
    running: null,
    authors: [],
    symbols: new Map(),
    affiliations: [],
    corresponding: [],
    keywords: null,
  };
  const visit = (n: Node) => {
    if (n.kind === 'environment' && /^(document|icmlauthorlist)$/.test(n.name))
      n.children.forEach(visit);
    if (n.kind !== 'command') return;
    const [first = [], second = []] = n.args
      .filter((a) => !a.optional)
      .map((a) => a.children);
    const key = keyText(first).trim();
    switch (n.name) {
      case 'twocolumn':
        n.args.forEach((a) => a.children.forEach(visit));
        break;
      case 'icmltitle':
        out.title ??= n;
        break;
      case 'icmltitlerunning':
        out.running = first;
        break;
      case 'icmlauthor':
        out.authors.push({
          name: first,
          keys: keyText(second)
            .split(',')
            .map((k) => k.trim())
            .filter(Boolean),
          node: n,
        });
        break;
      case 'icmlsetsymbol':
        out.symbols.set(key, second);
        break;
      case 'icmlaffiliation':
        out.affiliations.push({ key, text: second, node: n });
        break;
      case 'icmlcorrespondingauthor':
        out.corresponding.push({ name: first, email: second, node: n });
        break;
      case 'icmlkeywords':
        out.keywords = first;
        break;
    }
  };
  nodes.forEach(visit);
  return out;
}

/** The affiliations' numbers, in the order the authors name them. */
export function affiliationNumbers(front: IcmlFront): Map<string, number> {
  const numbers = new Map<string, number>();
  for (const key of front.authors.flatMap((a) => a.keys))
    if (!front.symbols.has(key) && !numbers.has(key))
      numbers.set(key, numbers.size + 1);
  return numbers;
}
