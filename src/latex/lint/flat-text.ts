import type { Node, RootNode } from '../ast/nodes.ts';
import type { Range } from '../source.ts';
import { SPACES } from '../math/symbols.ts';
import { proseArg, withoutRuleRanges } from './prose.ts';

/**
 * The document as a reader sees it, for rules about numbers: `$t(28) =
 * 2.20$, \textit{p} = .036` reads "t(28) = 2.20, p = .036", and `1{,}200`
 * reads "1,200". Each character remembers where in the source it came from.
 */
export interface FlatText {
  text: string;
  /** The source range of text[start, end). */
  range(start: number, end: number): Range;
}

/** Stands for anything that isn't plain text, so no pattern matches across it. */
const BARRIER = '\uFFFC';

/** Commands that only change how their argument looks. */
const LOOKS = new Set([
  'emph',
  'textbf',
  'textit',
  'textrm',
  'textsf',
  'texttt',
  'textsc',
  'textnormal',
  'text',
  'mbox',
  'underline',
  'ensuremath',
  'mathrm',
  'mathit',
  'mathbf',
  'mathsf',
]);

/** Commands that print a character the number rules look for, or nothing. */
const PRINTS: Record<string, string> = {
  '%': '%',
  chi: 'χ',
  mu: 'µ',
  circ: '°',
  textdegree: '°',
  lt: '<',
  gt: '>',
  left: '',
  right: '',
  bfseries: '',
  itshape: '',
  centering: '',
};

/** Commands that begin a new paragraph. */
const STARTS = new Set([
  'chapter',
  'section',
  'subsection',
  'subsubsection',
  'paragraph',
  'item',
  'par',
]);

/** One paragraph, table or argument at a time. */
export function flatten(nodes: Node[]): FlatText[] {
  const out: FlatText[] = [];
  let text = '';
  let at: Range[] = [];
  const end = () => {
    if (text.trim()) {
      const ranges = at;
      out.push({
        text,
        range: (s, e) => ({ start: ranges[s].start, end: ranges[e - 1].end }),
      });
    }
    text = '';
    at = [];
  };
  const put = (s: string, range: Range) => {
    text += s;
    for (let i = 0; i < s.length; i++) at.push(range);
  };
  /** Text set apart from what surrounds it: a footnote, a heading. */
  const apart = (children: Node[]) => out.push(...flatten(children));

  const walk = (list: Node[]) => {
    for (const n of withoutRuleRanges(list))
      switch (n.kind) {
        case 'text':
          for (let i = 0; i < n.value.length; i++) {
            const start = n.range.start + i;
            put(n.value[i], { start, end: start + 1 });
          }
          break;
        case 'space':
          put(' ', n.range);
          break;
        case 'parbreak':
          end();
          break;
        case 'comment':
          break;
        case 'special':
          if (n.char === '~') put(' ', n.range);
          else if (n.char === '&' || n.char === '#') put(BARRIER, n.range);
          break;
        case 'group':
        case 'math':
          walk(n.children);
          break;
        case 'environment':
          end();
          walk(n.children);
          end();
          break;
        case 'command': {
          if (STARTS.has(n.name)) end();
          if (LOOKS.has(n.name)) {
            for (const a of n.args) walk(a.children);
            break;
          }
          const prints =
            PRINTS[n.name] ?? (SPACES[n.name] !== undefined ? ' ' : BARRIER);
          put(prints, n.range);
          let m = 0;
          for (const a of n.args) {
            if (proseArg(n, a.optional, m)) apart(a.children);
            if (!a.optional) m++;
          }
          break;
        }
        default:
          put(BARRIER, n.range);
      }
  };
  walk(nodes);
  end();
  return out;
}

const cache = new WeakMap<RootNode, FlatText[]>();

/** The whole document, flattened once however many rules read it. */
export function flatDocument(root: RootNode): FlatText[] {
  let flat = cache.get(root);
  if (!flat) cache.set(root, (flat = flatten(root.children)));
  return flat;
}

/** A whole number, with or without thousands separators. */
export const INTEGER = String.raw`(?:\d{1,3}(?:,\d{3})+|\d+)`;
/** A decimal number, with or without its leading zero. */
export const DECIMAL = String.raw`(?:\d*\.\d+|\d+)`;

export const toNumber = (s: string): number => Number(s.replaceAll(',', ''));

/** How many digits follow the decimal point. */
export const decimals = (s: string): number => s.split('.')[1]?.length ?? 0;

/** Half a unit in the last of `places` decimals: how far rounding can move a number. */
export const halfUnit = (places: number): number => 0.5 * 10 ** -places;
