/**
 * Two versions of a document as one marked-up page (ADR 0044): the new
 * version's page, with what was deleted put back in its place. It compares
 * what the pages show, not the LaTeX, so markup never breaks and a
 * reference that was only renumbered is not a change. Pure.
 */
import { diffLists, mostlyRewritten } from '../changes/diff.ts';
import type { Hunk } from '../changes/diff.ts';
import type { HChild, HElement } from '../render/hnode.ts';
import { hasSource, joinText, textOf } from '../render/sources.ts';

/** A version's page, rendered with `sources`, and its LaTeX. */
export interface RevisionSide {
  tree: HElement;
  source: string;
}

type Mark = 'rev-del' | 'rev-ins';

/** Text styling that can be cut in the middle; other elements are units. */
const FONTS = new Set(
  'bf it sl sc tt rm sf up md normalfont size-tiny size-scriptsize size-footnotesize size-small size-normalsize size-large size-Large size-LARGE size-huge size-Huge'.split(
    ' '
  )
);
/** Numbers the renderer gives: a new one is not a change of the author's. */
const NUMBERS = new Set(
  'secnum eqno footnote-mark item-label caption-label toc-num lst-num alg-num'.split(
    ' '
  )
);
/** Blocks marked as a whole, old and new. */
const UNITS = new Set(['math-display', 'lst-line', 'alg-line']);
/** Classes that say where a block stands, not what it is. */
const PLACE = new Set(['noindent', 'vmode', 'runin']);
const INLINE = new Set(['span', 'em', 'u', 'sup', 'br', 'img', 'math', 'code']);
/** How much of two blocks must be the same words to compare them inside. */
const SIMILAR = 0.3;

const classes = (el: HElement) =>
  (el.attrs.class ?? '').split(' ').filter((c) => c && !PLACE.has(c));
const nameOf = (el: HElement) => [el.tag, ...classes(el)].join('.');
const isElement = (n: HChild): n is HElement => textOf(n) === null;

const cuttable = (el: HElement) =>
  el.tag === 'em' ||
  el.tag === 'u' ||
  (el.tag === 'span' &&
    classes(el).length > 0 &&
    classes(el).every((c) => FONTS.has(c)));

/** A word, a space, or one thing in a line, and the styling around it. */
interface Atom {
  key: string;
  node: HChild;
  path: HElement[];
}

const BLANK = ' ';
const isBlank = (key: string) => key === BLANK;
const WORD = /[\p{L}\p{N}]+|\s+|./gsu;

class Side {
  source: string;
  private keys = new Map<HElement, string>();

  constructor(source: string) {
    this.source = source;
  }

  /** LaTeX as compared: a new \label or line break changes nothing. */
  latex({ start, end }: { start: number; end: number }) {
    return this.source
      .slice(start, end)
      .replace(/\\label\s*\{[^}]*\}/g, '')
      .replace(/\s+/g, ' ')
      .trim();
  }

  /** What a node shows, as a string to compare by. */
  key(node: HChild): string {
    if (!isElement(node))
      return this.words(node)
        .map((w) => w.key)
        .join('\u0001');
    let key = this.keys.get(node);
    if (key === undefined) {
      const inside = node.range
        ? this.latex(node.range)
        : classes(node).some((c) => NUMBERS.has(c)) && !hasSource(node)
          ? ''
          : node.children.map((c) => this.key(c)).join('\u0001');
      key = `<${nameOf(node)} ${node.attrs.alt ?? ''}>${inside}</>`;
      this.keys.set(node, key);
    }
    return key;
  }

  /** The words of a text; what a command printed (\ref, \%) is one. */
  words(node: HChild): { key: string; text: string }[] {
    const text = textOf(node)!;
    const out: { key: string; text: string }[] = [];
    const split = (from: number, to: number) => {
      for (const [w] of text.slice(from, to).matchAll(WORD))
        out.push({ key: /^\s+$/.test(w) ? BLANK : w, text: w });
    };
    let at = 0;
    for (const r of (typeof node === 'string' ? undefined : node.runs) ?? []) {
      if (r.end - r.start === r.length || this.source[r.start] !== '\\')
        continue;
      split(at, r.at);
      at = r.at + r.length;
      out.push({ key: this.latex(r), text: text.slice(r.at, at) });
    }
    split(at, text.length);
    return out;
  }

  atoms(children: HChild[], path: HElement[] = []): Atom[] {
    const styled = path.map(nameOf).join('/');
    return children.flatMap((c): Atom[] => {
      if (!isElement(c))
        return this.words(c).map(({ key, text }) => ({
          key: isBlank(key) ? key : `${styled}|${key}`,
          node: text,
          path,
        }));
      if (cuttable(c)) return this.atoms(c.children, [...path, c]);
      return [{ key: `${styled}|${this.key(c)}`, node: c, path }];
    });
  }
}

const marked = (el: HElement, mark: Mark): HElement => ({
  ...el,
  attrs: {
    ...el.attrs,
    class: el.attrs.class ? `${el.attrs.class} ${mark}` : mark,
  },
});

/** Atoms back as inline content, inside the styling they came from. */
function build(atoms: Atom[], depth = 0): HChild[] {
  const out: HChild[] = [];
  for (let i = 0; i < atoms.length;) {
    const el = atoms[i].path[depth];
    let j = i + 1;
    if (el) {
      while (j < atoms.length && atoms[j].path[depth] === el) j++;
      out.push({ ...el, children: build(atoms.slice(i, j), depth + 1) });
    } else {
      const { node } = atoms[i];
      const last = out.at(-1);
      if (typeof node === 'string' && typeof last === 'string')
        out[out.length - 1] = joinText(last, node);
      else out.push(node);
    }
    i = j;
  }
  return out;
}

class TreeDiff {
  a: Side;
  b: Side;

  constructor(a: string, b: string) {
    this.a = new Side(a);
    this.b = new Side(b);
  }

  inline(a: HChild[], b: HChild[]): HChild[] {
    const x = this.a.atoms(a);
    const y = this.b.atoms(b);
    const [kx, ky] = [x.map((t) => t.key), y.map((t) => t.key)];
    let hunks = diffLists(kx, ky, isBlank);
    if (!hunks || mostlyRewritten(kx, ky, hunks, isBlank))
      hunks = [{ a: [0, x.length], b: [0, y.length] }];
    const out: HChild[] = [];
    const add = (atoms: Atom[], mark?: Mark) => {
      if (!atoms.length) return;
      const nodes = build(atoms);
      out.push(
        ...(mark
          ? [{ tag: 'span', attrs: { class: mark }, children: nodes }]
          : nodes)
      );
    };
    let at = 0;
    for (const h of hunks) {
      add(y.slice(at, h.b[0]));
      add(x.slice(...h.a), 'rev-del');
      add(y.slice(...h.b), 'rev-ins');
      at = h.b[1];
    }
    add(y.slice(at));
    return out;
  }

  /** How alike two blocks are, from 0 to 1, by the words in them. */
  alike(a: HElement, b: HElement): number {
    const words = (side: Side, el: HElement): string[] =>
      isElement(el) && !el.range && !UNITS.has(classes(el)[0])
        ? el.children.flatMap((c) =>
            isElement(c) ? words(side, c) : side.words(c).map((w) => w.key)
          )
        : [side.key(el)];
    const x = words(this.a, a).filter((w) => !isBlank(w));
    const y = words(this.b, b).filter((w) => !isBlank(w));
    const count = new Map<string, number>();
    for (const w of x) count.set(w, (count.get(w) ?? 0) + 1);
    let common = 0;
    for (const w of y) {
      const n = count.get(w) ?? 0;
      if (n) common++;
      count.set(w, n - 1);
    }
    return x.length + y.length ? (2 * common) / (x.length + y.length) : 1;
  }

  comparable(a: HElement, b: HElement): boolean {
    if (a.tag !== b.tag || classes(a)[0] !== classes(b)[0]) return false;
    if (a.range || b.range || UNITS.has(classes(a)[0])) return false;
    if (a.tag === 'tr' && a.children.length !== b.children.length) return false;
    return this.alike(a, b) >= SIMILAR;
  }

  blocks(a: HElement[], b: HElement[]): HElement[] {
    const keys = (side: Side, els: HElement[]) => els.map((e) => side.key(e));
    const hunks: Hunk[] = diffLists(keys(this.a, a), keys(this.b, b)) ?? [
      { a: [0, a.length], b: [0, b.length] },
    ];
    const out: HElement[] = [];
    let at = 0;
    for (const h of hunks) {
      out.push(...b.slice(at, h.b[0]));
      let from = h.a[0];
      const waiting: HElement[] = [];
      for (const el of b.slice(...h.b)) {
        const match = a.findIndex(
          (o, i) => i >= from && i < h.a[1] && this.comparable(o, el)
        );
        if (match < 0) {
          waiting.push(marked(el, 'rev-ins'));
          continue;
        }
        out.push(
          ...a.slice(from, match).map((o) => marked(o, 'rev-del')),
          ...waiting.splice(0),
          this.element(a[match], el)
        );
        from = match + 1;
      }
      out.push(
        ...a.slice(from, h.a[1]).map((o) => marked(o, 'rev-del')),
        ...waiting
      );
      at = h.b[1];
    }
    out.push(...b.slice(at));
    return out;
  }

  /** Two comparable elements as one. */
  element(a: HElement, b: HElement): HElement {
    if (this.a.key(a) === this.b.key(b)) return b;
    const inline = [...a.children, ...b.children].some(
      (c) => !isElement(c) || INLINE.has(c.tag)
    );
    if (inline || !b.children.length || !a.children.length)
      return { ...b, children: this.inline(a.children, b.children) };
    const [x, y] = [a.children as HElement[], b.children as HElement[]];
    return {
      ...b,
      children:
        b.tag === 'tr'
          ? y.map((cell, i) => this.element(x[i], cell))
          : this.blocks(x, y),
    };
  }
}

export function diffTrees(a: RevisionSide, b: RevisionSide): HElement {
  const diff = new TreeDiff(a.source, b.source);
  return {
    ...b.tree,
    children: diff.blocks(
      a.tree.children as HElement[],
      b.tree.children as HElement[]
    ),
  };
}
