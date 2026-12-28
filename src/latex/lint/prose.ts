import type { CommandNode, Node, RootNode } from '../ast/nodes.ts';
import { lookupCommand } from '../commands/registry.ts';

/**
 * The document's prose, for rules about text (AGENTS §8): math, verbatim,
 * comments, keys, labels, URLs, file names, lengths and package options are
 * left out. A run is the inline content of one paragraph at one level; each
 * text argument of a command (\section{…}, \emph{…}) and each environment's
 * body is a run of its own. Within a run, a skipped node (math, a command)
 * stays in place, so rules can see what is next to what.
 */
export type ProseRun = Node[];

/** Commands none of whose arguments are prose. */
const NOT_PROSE = new Set([
  'documentclass',
  'usepackage',
  'RequirePackage',
  'includegraphics',
  'graphicspath',
  'input',
  'include',
  'lstset',
  'lstdefinestyle',
  'lstinputlisting',
  'hspace',
  'vspace',
  'setlength',
  'addtolength',
  'setcounter',
  'addtocounter',
  'newcommand',
  'renewcommand',
  'providecommand',
  'newenvironment',
  'cmidrule',
  'cline',
  'pagestyle',
  'thispagestyle',
  'pagenumbering',
]);

/** Commands whose first mandatory arguments are not prose. */
const LEADING_NOT_PROSE = new Map([
  ['multicolumn', 2],
  ['href', 1],
]);

/** Whether the command's argument at `index` (its mandatory number `m`) is prose. */
export function proseArg(
  node: CommandNode,
  optional: boolean,
  m: number
): boolean {
  if (NOT_PROSE.has(node.name)) return false;
  if (optional) return true;
  if (lookupCommand(node.name)?.raw) return false;
  return m >= (LEADING_NOT_PROSE.get(node.name) ?? 0);
}

/**
 * Siblings without the trim and range after each \\cmidrule: the parser
 * leaves `(lr){2-3}` as text and a group (see the registry).
 */
export function withoutRuleRanges(nodes: Node[]): Node[] {
  if (!nodes.some((n) => n.kind === 'command' && n.name === 'cmidrule'))
    return nodes;
  let after = false;
  return nodes.filter((n) => {
    if (n.kind === 'command') after = n.name === 'cmidrule';
    else if (after && n.kind === 'group') {
      after = false;
      return false;
    } else if (after && n.kind === 'text') return !/^\([lr]*\)$/.test(n.value);
    return true;
  });
}

const cache = new WeakMap<RootNode, ProseRun[]>();

/** Every run, read once however many rules ask. */
export function proseRuns(root: RootNode): ProseRun[] {
  const known = cache.get(root);
  if (known) return known;
  const runs: ProseRun[] = [];
  const walk = (nodes: Node[]) => {
    let run: ProseRun = [];
    const end = () => {
      if (run.length) runs.push(run);
      run = [];
    };
    for (const n of withoutRuleRanges(nodes)) {
      switch (n.kind) {
        case 'parbreak':
          end();
          break;
        case 'command': {
          run.push(n);
          let m = 0;
          for (const a of n.args) {
            if (proseArg(n, a.optional, m)) walk(a.children);
            if (!a.optional) m++;
          }
          break;
        }
        case 'group':
          run.push(n);
          walk(n.children);
          break;
        case 'environment':
          end();
          if (!n.mathMode) walk(n.children);
          break;
        default:
          // text, space, special, and skipped math, verbatim and comments.
          run.push(n);
      }
    }
    end();
  };
  walk(root.children);
  cache.set(root, runs);
  return runs;
}
