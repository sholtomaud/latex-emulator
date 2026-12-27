import type { Node, RootNode } from '../ast/nodes.ts';
import type { Range } from '../source.ts';
import { ACCENTS } from '../math/symbols.ts';
import { walkAll } from './walk.ts';

/** One symbol where it is written: `\hat{x}_i` is x (accented), then i. */
export interface MathSymbol {
  kind: 'symbol';
  /** `x` or `\lambda`, whatever its font or accent. */
  name: string;
  /** Fonts and accents around this symbol alone, outermost first. */
  wrappers: string[];
  script: '' | '_' | '^';
  /** The letter or command itself. */
  range: Range;
  /** With its fonts and accents. */
  outer: Range;
}

/** What a formula says, in order, for the notation rules. */
export type MathEvent =
  | MathSymbol
  /** `relation`: not one in a script, such as i = 1 under a sum;
   * `text`: words (\text, \mathrm); `row`: a line break. */
  | { kind: 'text' | 'command' | 'relation' | 'row' | 'other'; value: string };

/** Greek letters. \pi is the constant; \Delta and \delta often mean “change in”. */
const GREEK = new Set(
  `alpha beta gamma delta epsilon varepsilon zeta eta theta vartheta iota
   kappa lambda mu nu xi pi varpi rho varrho sigma varsigma tau upsilon phi
   varphi chi psi omega Gamma Delta Theta Lambda Xi Pi Sigma Upsilon Phi Psi
   Omega`.split(/\s+/)
);

const FONTS = ['mathbf', 'boldsymbol', 'bm', 'mathit', 'mathsf'];
const WRAPPERS = new Set([...FONTS, ...Object.keys(ACCENTS)]);

/** Words, or alphabets with set meanings (\mathbb{R}, \mathcal{N}). */
const WORDS = new Set([
  'text',
  'textrm',
  'textit',
  'textbf',
  'textnormal',
  'mbox',
  'mathrm',
  'operatorname',
  'mathbb',
  'mathcal',
  'mathfrak',
  'mathtt',
]);

/** Commands whose arguments aren't part of the formula. */
const NOT_MATH = new Set(['label', 'tag', 'ref', 'eqref', 'hspace', 'cite']);

const RELATIONS = new Set(
  `leq le geq ge neq ne equiv approx cong sim simeq propto ll gg subset
   supset subseteq supseteq in notin ni to rightarrow Rightarrow mapsto iff
   implies coloneqq doteq prec succ preceq succeq mid`.split(/\s+/)
);

interface State {
  script: MathSymbol['script'];
  wrappers: string[];
  /** Start of the outermost wrapper. */
  start?: number;
  end?: number;
}

const wordsOf = (nodes: Node[]): string =>
  nodes
    .map((n) => (n.kind === 'text' ? n.value : n.kind === 'space' ? ' ' : ''))
    .join('');

/** Whether `nodes` are one letter or one command, so an accent is on it alone. */
function single(nodes: Node[]): boolean {
  const real = nodes.filter((n) => n.kind !== 'space');
  return (
    real.length === 1 &&
    (real[0].kind === 'command' ||
      (real[0].kind === 'text' && real[0].value.length === 1))
  );
}

export function mathEvents(nodes: Node[]): MathEvent[] {
  const out: MathEvent[] = [];
  const symbol = (name: string, range: Range, s: State) =>
    out.push({
      kind: 'symbol',
      name,
      wrappers: s.wrappers,
      script: s.script,
      range,
      outer: { start: s.start ?? range.start, end: s.end ?? range.end },
    });

  const characters = (value: string, start: number, s: State) => {
    for (let i = 0; i < value.length; i++) {
      const c = value[i];
      if (/[A-Za-z]/.test(c))
        symbol(c, { start: start + i, end: start + i + 1 }, s);
      else
        out.push({
          kind: !s.script && /[=<>]/.test(c) ? 'relation' : 'other',
          value: c,
        });
    }
  };

  const walk = (list: Node[], state: State) => {
    /** What applies to the next atom only: a script, or `\vec` before `x`. */
    let next: State | null = null;
    for (const n of list) {
      if (n.kind === 'space' || n.kind === 'comment' || n.kind === 'parbreak')
        continue;
      if (n.kind === 'special') {
        if (n.char === '_' || n.char === '^')
          next = { script: state.script || n.char, wrappers: [] };
        continue;
      }
      const s: State = next ?? state;
      next = null;
      if (n.kind === 'text') {
        // An unbraced argument is one character: x_12 is x with index 1.
        const own = s === state ? 0 : 1;
        characters(n.value.slice(0, own), n.range.start, s);
        characters(n.value.slice(own), n.range.start + own, state);
      } else if (n.kind === 'command') {
        const args = n.args.filter((a) => !a.optional);
        if (WRAPPERS.has(n.name)) {
          const inner: State = {
            script: s.script,
            wrappers: [...s.wrappers, n.name],
            start: s.start ?? n.range.start,
          };
          if (!args.length) next = inner;
          else if (single(args[0].children))
            walk(args[0].children, { ...inner, end: s.end ?? n.range.end });
          else walk(args[0].children, { script: s.script, wrappers: [] });
        } else if (GREEK.has(n.name)) symbol(`\\${n.name}`, n.nameRange, s);
        else if (WORDS.has(n.name))
          out.push({
            kind: 'text',
            value: args.map((a) => wordsOf(a.children)).join(' '),
          });
        else if (n.name === '\\' || n.name === 'cr')
          out.push({ kind: 'row', value: n.name });
        else if (RELATIONS.has(n.name) && !s.script)
          out.push({ kind: 'relation', value: n.name });
        else {
          out.push({ kind: 'command', value: n.name });
          if (!NOT_MATH.has(n.name))
            for (const a of args) walk(a.children, plainState(s));
        }
      } else if ('children' in n) walk(n.children, plainState(s));
    }
  };
  walk(nodes, { script: '', wrappers: [] });
  return out;
}

const plainState = (s: State): State => ({ script: s.script, wrappers: [] });

export interface Formula {
  display: boolean;
  events: MathEvent[];
}

const cache = new WeakMap<RootNode, Formula[]>();

/** Every formula in the document, read once however many rules ask. */
export function formulas(root: RootNode): Formula[] {
  const known = cache.get(root);
  if (known) return known;
  const out: Formula[] = [];
  let end = -1;
  walkAll(root, (n) => {
    const math = n.kind === 'math' || (n.kind === 'environment' && n.mathMode);
    // A cases or aligned inside a formula is part of it.
    if (!math || n.range.start < end) return;
    end = n.range.end;
    out.push({
      display: n.kind !== 'math' || n.display,
      events: mathEvents(n.children),
    });
  });
  cache.set(root, out);
  return out;
}
