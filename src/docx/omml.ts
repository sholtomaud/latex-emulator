/**
 * MathML (as src/latex/math makes it) → OMML, Word's own equations, so a
 * co-author can edit them (ADR 0038). Element names and their order follow
 * ECMA-376 part 1, §22.1 (shared-math.xsd). Pure.
 */
import { BIG_OPERATORS, LIMIT_FUNCTIONS } from '../latex/math/symbols.ts';
import type { HChild, HElement } from '../render/hnode.ts';
import { escapeXml, x } from './xml.ts';

interface Style {
  /** \displaystyle: limits go above and below. */
  display: boolean;
}

/** U+2061 FUNCTION APPLICATION, which mathml.ts puts after \sin, \log… */
const APPLY = '\u2061';
/** Fills a slot Word would otherwise show as a dotted box. */
const EMPTY = '\u200b';

const NARY = new Set(Object.values(BIG_OPERATORS).map(([c]) => c));
const LIMIT_NAMES = new Set(Object.values(LIMIT_FUNCTIONS));
const RELATIONS = '=≠<>≤≥≈≡∼≃≅∝∈∉⊂⊆⊃⊇→⇒⇔↦⟶⟹⟺';
const BARS = new Set(['|', '‖']);
/** Where a sum's or an integral's operand ends. */
const OPERAND_ENDS = new Set([...RELATIONS, ...'+−±∓,;:.']);

/** mathml.ts's accent marks → the combining characters Word uses. */
const COMBINING: Record<string, string> = {
  '^': '\u0302',
  ˇ: '\u030c',
  '~': '\u0303',
  '´': '\u0301',
  '`': '\u0300',
  '˙': '\u0307',
  '¨': '\u0308',
  '˘': '\u0306',
  '¯': '\u0305',
  '→': '\u20d7',
  '←': '\u20d6',
};

const val = (tag: string, v: string) => x(`m:${tag}`, { 'm:val': v });
const isEl = (c: HChild | undefined): c is HElement =>
  c !== undefined && typeof c !== 'string';
const textOf = (c: HChild | undefined): string =>
  c === undefined
    ? ''
    : typeof c === 'string'
      ? c
      : c.children.map(textOf).join('');

const MATH_FONT = x(
  'w:rPr',
  {},
  x('w:rFonts', { 'w:ascii': 'Cambria Math', 'w:hAnsi': 'Cambria Math' })
);

function run(text: string, kind: 'math' | 'upright' | 'text' = 'math'): string {
  if (!text) return '';
  return x(
    'm:r',
    {},
    kind === 'upright'
      ? x('m:rPr', {}, val('sty', 'p'))
      : kind === 'text'
        ? x('m:rPr', {}, x('m:nor'))
        : '',
    kind === 'text' ? '' : MATH_FONT,
    x('m:t', { 'xml:space': 'preserve' }, escapeXml(text))
  );
}

/** The content of <m:oMath> for these MathML nodes. */
export function ommlContent(
  nodes: HChild[],
  style: Style = { display: false }
): string {
  return row(nodes, style);
}

/** <m:oMath> for a <math> element. */
export function oMath(math: HElement): string {
  return x(
    'm:oMath',
    {},
    row([math], { display: math.attrs.displaystyle === 'true' })
  );
}

const SCRIPTED = new Set([
  'msub',
  'msup',
  'msubsup',
  'munder',
  'mover',
  'munderover',
]);

/** What the scripts and limits around `c` are attached to. */
function baseOf(c: HChild | undefined): HElement | null {
  let el = isEl(c) ? c : null;
  while (el && SCRIPTED.has(el.tag)) {
    const inner: HChild | undefined = el.children[0];
    el = isEl(inner) ? inner : null;
  }
  return el;
}

const isMo = (c: HChild | undefined): c is HElement =>
  isEl(c) && c.tag === 'mo';
const isApply = (c: HChild | undefined) => isMo(c) && textOf(c) === APPLY;
/** A typed bracket: the renderer marks these prefix and postfix. */
const opens = (c: HChild) => isMo(c) && c.attrs.form === 'prefix';
const closes = (c: HChild) => {
  const base = baseOf(c);
  return base?.tag === 'mo' && base.attrs.form === 'postfix';
};

/** The index of the bracket closing the one at `from`, or -1. */
function closingIndex(nodes: HChild[], from: number): number {
  let depth = 0;
  for (let i = from; i < nodes.length; i++) {
    if (opens(nodes[i])) depth++;
    else if (closes(nodes[i]) && --depth === 0) return i;
  }
  return -1;
}

/** The bar pairing with the one at `from`, as in |x|, or -1. */
function closingBar(nodes: HChild[], from: number): number {
  const bar = textOf(nodes[from]);
  const before = nodes[from - 1];
  // After a letter or a number it separates: P(A|B).
  if (before !== undefined && !(isMo(before) && !closes(before))) return -1;
  for (let i = from + 1; i < nodes.length; i++) {
    if (opens(nodes[i])) i = Math.max(i, closingIndex(nodes, i));
    else if (closes(nodes[i])) return -1;
    else {
      const base = baseOf(nodes[i]);
      if (base?.tag === 'mo' && !base.attrs.fence && textOf(base) === bar)
        return i > from + 1 ? i : -1;
    }
  }
  return -1;
}

/** Where the operand of a sum or integral starting at `from` ends. */
function operandEnd(nodes: HChild[], from: number): number {
  for (let i = from; i < nodes.length; i++) {
    const n = nodes[i];
    if (opens(n)) {
      const end = closingIndex(nodes, i);
      if (end > 0) i = end;
      continue;
    }
    if (closes(n)) return i;
    if (isMo(n) && i > from && OPERAND_ENDS.has(textOf(n))) return i;
    if (isEl(n) && n.tag === 'mspace' && parseFloat(n.attrs.width) >= 1)
      return i;
  }
  return nodes.length;
}

/** Where the argument of a function starting at `from` ends. */
function argumentEnd(nodes: HChild[], from: number): number {
  let i = from;
  const isSpace = (c: HChild | undefined) => isEl(c) && c.tag === 'mspace';
  while (isSpace(nodes[i])) i++;
  const n: HChild | undefined = nodes[i];
  if (n === undefined) return from;
  if (isApply(nodes[i + 1])) return Math.max(argumentEnd(nodes, i + 2), i + 2);
  if (opens(n)) {
    const end = closingIndex(nodes, i);
    return end < 0 ? from : end + 1;
  }
  const base = baseOf(n);
  if (base?.tag === 'mo')
    return NARY.has(textOf(base)) ? operandEnd(nodes, i + 1) : from;
  return i + 1;
}

/** \lim, \max…: names whose limits go below them. */
const isLimitName = (c: HChild) => {
  const base = baseOf(c);
  return base?.tag === 'mi' && LIMIT_NAMES.has(textOf(base));
};

function row(nodes: HChild[], style: Style): string {
  // TeX's {}=b: without it the relation has nothing to stand off from.
  let out =
    isMo(nodes[0]) && nodes.length > 1 && RELATIONS.includes(textOf(nodes[0]))
      ? run(EMPTY)
      : '';
  for (let i = 0; i < nodes.length;) {
    const n = nodes[i];
    const base = baseOf(n);
    if (base?.tag === 'mo' && NARY.has(textOf(base))) {
      const end = operandEnd(nodes, i + 1);
      out += nary(
        isEl(n) ? n : base,
        row(nodes.slice(i + 1, end), style),
        style
      );
      i = end;
      continue;
    }
    const applied = isApply(nodes[i + 1]);
    if (applied || isLimitName(n)) {
      const from = i + (applied ? 2 : 1);
      const end = argumentEnd(nodes, from);
      const name = node(n, style);
      out +=
        end > from
          ? x(
              'm:func',
              {},
              x('m:fName', {}, name),
              slot('e', nodes.slice(from, end), style)
            )
          : name;
      i = end;
      continue;
    }
    const bar = isMo(n) && !n.attrs.fence && BARS.has(textOf(n));
    if (opens(n) || bar) {
      const end = bar ? closingBar(nodes, i) : closingIndex(nodes, i);
      if (end > 0) {
        const close = nodes[end];
        const d = delimiter(
          textOf(n),
          textOf(baseOf(close)!),
          [nodes.slice(i + 1, end)],
          style,
          { grow: false }
        );
        // (a+b)^2: the script belongs to the whole bracket.
        out += isEl(close) && !isMo(close) ? scripts(close, style, d) : d;
        i = end + 1;
        continue;
      }
    }
    out += node(n, style);
    i++;
  }
  return out;
}

/** An argument element; never empty, which Word shows as a box. */
function slot(tag: string, nodes: HChild[], style: Style): string {
  return x(`m:${tag}`, {}, row(nodes, style) || run(EMPTY));
}

function delimiter(
  open: string,
  close: string,
  parts: HChild[][],
  style: Style,
  { grow = true, sep = '' } = {}
): string {
  return x(
    'm:d',
    {},
    x(
      'm:dPr',
      {},
      val('begChr', open),
      sep ? val('sepChr', sep) : '',
      val('endChr', close),
      grow ? '' : val('grow', '0')
    ),
    ...parts.map((p) => slot('e', p, style))
  );
}

function node(n: HChild, style: Style): string {
  if (typeof n === 'string') return run(n);
  const text = () => textOf(n);
  switch (n.tag) {
    case 'mi':
    case 'mn': {
      // One letter is italic, as Word makes it by itself. Anything longer,
      // marked upright, or from a mathematical alphabet is set as it is.
      const t = text();
      const upright =
        n.tag === 'mi' &&
        (n.attrs.mathvariant === 'normal' ||
          [...t].length > 1 ||
          /[\u2100-\u214f\u{1d400}-\u{1d7ff}]/u.test(t));
      return run(t, upright ? 'upright' : 'math');
    }
    case 'mo': {
      const t = text();
      if (t === APPLY) return '';
      return /^[a-z]{2,}$/i.test(t) ? run(` ${t} `, 'upright') : run(t);
    }
    case 'mtext':
      return run(text(), 'text');
    case 'mspace':
      return run(spaces(parseFloat(n.attrs.width)), 'upright');
    case 'mstyle':
      return row(n.children, {
        display:
          n.attrs.displaystyle === undefined
            ? style.display
            : n.attrs.displaystyle === 'true',
      });
    case 'msub':
    case 'msup':
    case 'msubsup':
    case 'munder':
    case 'mover':
    case 'munderover':
      return scripts(n, style);
    case 'mfrac': {
      const inner = { display: false };
      return x(
        'm:f',
        {},
        n.attrs.linethickness === '0'
          ? x('m:fPr', {}, val('type', 'noBar'))
          : '',
        slot('num', [n.children[0]], inner),
        slot('den', [n.children[1]], inner)
      );
    }
    case 'msqrt':
      return x(
        'm:rad',
        {},
        x('m:radPr', {}, val('degHide', '1')),
        x('m:deg'),
        slot('e', n.children, style)
      );
    case 'mroot':
      return x(
        'm:rad',
        {},
        slot('deg', [n.children[1]], { display: false }),
        slot('e', [n.children[0]], style)
      );
    case 'mtable':
      return table(n);
    case 'mrow':
      return fenced(n.children, style) ?? row(n.children, style);
    default:
      return row(n.children, style);
  }
}

/** \left…\right, and the brackets around a matrix, cases or \binom. */
function fenced(nodes: HChild[], style: Style): string | null {
  const first = nodes[0];
  const last = nodes.at(-1);
  const isFence = (c: HChild | undefined) =>
    isMo(c) && c.attrs.fence === 'true';
  const isBox = (c: HChild | undefined) =>
    isEl(c) &&
    (c.tag === 'mtable' ||
      (c.tag === 'mfrac' && c.attrs.linethickness === '0'));
  const bare = (c: HChild | undefined) => isMo(c) && !c.attrs.form;
  let open = isFence(first);
  let close = nodes.length > 1 && isFence(last);
  if (!open && !close && nodes.length <= 3) {
    open = bare(first) && isBox(nodes[1]);
    close = bare(last) && isBox(nodes.at(-2));
  }
  if (!open && !close) return null;
  const inner = nodes.slice(open ? 1 : 0, close ? -1 : undefined);
  // \middle: a stretching operator directly inside.
  const parts: HChild[][] = [[]];
  let sep = '';
  for (const c of inner)
    if (isMo(c) && c.attrs.stretchy === 'true' && !c.attrs.fence) {
      sep ||= textOf(c);
      parts.push([]);
    } else parts.at(-1)!.push(c);
  return delimiter(
    open ? textOf(first) : '',
    close ? textOf(last) : '',
    parts,
    style,
    { sep }
  );
}

/** Spaces of about this many em. A negative one has no character. */
function spaces(em: number): string {
  if (!(em > 0)) return '';
  if (em >= 1) return '\u2003'.repeat(Math.round(em));
  if (em >= 0.45) return '\u2002';
  if (em >= 0.3) return '\u2004';
  return em > 0.2 ? '\u2005' : '\u2009';
}

/** A script or limit element's parts, by where they go. */
function parts(n: HElement) {
  const [base, a, b] = n.children;
  switch (n.tag) {
    case 'msub':
    case 'munder':
      return { base, sub: a };
    case 'msup':
    case 'mover':
      return { base, sup: a };
    default:
      return { base, sub: a, sup: b };
  }
}

function nary(n: HElement, operand: string, style: Style): string {
  const { sub, sup } = n.tag === 'mo' ? {} : parts(n);
  const base = baseOf(n)!;
  const under =
    n.tag.startsWith('munder') || n.tag === 'mover'
      ? style.display || base.attrs.movablelimits === 'false'
      : false;
  const small = { display: false };
  return x(
    'm:nary',
    {},
    x(
      'm:naryPr',
      {},
      val('chr', textOf(base)),
      val('limLoc', under ? 'undOvr' : 'subSup'),
      sub === undefined ? val('subHide', '1') : '',
      sup === undefined ? val('supHide', '1') : ''
    ),
    x('m:sub', {}, sub === undefined ? '' : row([sub], small)),
    x('m:sup', {}, sup === undefined ? '' : row([sup], small)),
    x('m:e', {}, operand || run(EMPTY))
  );
}

/** Scripts, limits and accents. `done` is the base, already converted. */
function scripts(n: HElement, style: Style, done?: string): string {
  const { base, sub, sup } = parts(n);
  const small = { display: false };
  const e = done === undefined ? slot('e', [base], style) : x('m:e', {}, done);
  const mark = textOf(sup ?? sub);

  if (n.attrs.accent === 'true' && mark !== '‾')
    return x(
      'm:acc',
      {},
      x('m:accPr', {}, val('chr', COMBINING[mark] ?? mark)),
      e
    );
  if (n.attrs.accent === 'true' || n.attrs.accentunder === 'true')
    return x('m:bar', {}, x('m:barPr', {}, val('pos', sup ? 'top' : 'bot')), e);
  if (mark === '⏞' || mark === '⏟')
    return x(
      'm:groupChr',
      {},
      x(
        'm:groupChrPr',
        {},
        val('chr', mark),
        val('pos', sup ? 'top' : 'bot'),
        val('vertJc', sup ? 'bot' : 'top')
      ),
      e
    );

  // \lim_{n}: below it in a display, beside it in a line of text.
  const operator = baseOf(n);
  const limits = ['munder', 'mover', 'munderover'].includes(n.tag);
  const beside =
    !limits ||
    (n.attrs.class === 'limits' &&
      operator?.tag === 'mi' &&
      !style.display &&
      operator.attrs.movablelimits !== 'false');
  if (beside) {
    // \sin^2, \log_2: the name as text, or LibreOffice reads a function
    // with its argument missing.
    const name =
      done === undefined && isEl(base) && base.tag === 'mi' ? textOf(base) : '';
    const whole = /^[a-z ]{2,}$/i.test(name)
      ? x('m:e', {}, run(name, 'text'))
      : e;
    const tag = sub && sup ? 'm:sSubSup' : sub ? 'm:sSub' : 'm:sSup';
    return x(
      tag,
      {},
      whole,
      sub ? slot('sub', [sub], small) : '',
      sup ? slot('sup', [sup], small) : ''
    );
  }
  let out = e;
  if (sub) out = x('m:limLow', {}, out, slot('lim', [sub], small));
  if (sup)
    out = x(
      'm:limUpp',
      {},
      sub ? x('m:e', {}, out) : out,
      slot('lim', [sup], small)
    );
  return out;
}

function table(n: HElement): string {
  const rows = n.children.filter(isEl).map((r) => r.children.filter(isEl));
  const style = { display: n.attrs.displaystyle === 'true' };
  const aligns = n.attrs.columnalign?.split(' ') ?? [];
  // aligned, split: Word's equation array lines up at each &.
  if (style.display && aligns.length)
    return equationArray(
      rows.map((r) => r.map((cell) => cell.children)),
      style
    );
  const cols = Math.max(...rows.map((r) => r.length), 1);
  const columns = Array.from({ length: cols }, (_, i) =>
    x(
      'm:mc',
      {},
      x('m:mcPr', {}, val('count', '1'), val('mcJc', aligns[i] ?? 'center'))
    )
  );
  return x(
    'm:m',
    {},
    x('m:mPr', {}, val('plcHide', '1'), x('m:mcs', {}, ...columns)),
    ...rows.map((r) =>
      x(
        'm:mr',
        {},
        ...Array.from({ length: cols }, (_, i) =>
          x('m:e', {}, r[i] ? row(r[i].children, style) : '')
        )
      )
    )
  );
}

/** Rows of cells as <m:eqArr>: an & run between the cells aligns them. */
function equationArray(rows: HChild[][][], style: Style): string {
  return x(
    'm:eqArr',
    {},
    ...rows.map((cells) =>
      x('m:e', {}, cells.map((c) => row(c, style)).join(run('&')) || run(EMPTY))
    )
  );
}
