/**
 * What a co-author's Word file says against what we exported (ADR 0045),
 * word by word. The file's own tracked changes aren't needed for this, so
 * edits made with tracking off are found too. Pure.
 */
import { diffLists } from '../changes/diff.ts';
import type { Hunk } from '../changes/diff.ts';
import type { Range } from '../latex/source.ts';
import { lengthOf } from './reader.ts';
import type { Span, WordPara } from './reader.ts';

export interface Token {
  /** Tokens with the same key are the same. */
  key: string;
  /** Its paragraph, and its characters there; [end, end] for the mark. */
  para: number;
  at: [number, number];
  kind: 'word' | 'space' | 'math' | 'note' | 'image' | 'mark' | 'cell';
  /** The source it came from, in pieces when markup is between them. */
  pieces: Range[] | null;
  /** Part of what one command drew (a citation, a number): all or nothing. */
  atom?: Range;
}

const TOKEN = /[\p{L}\p{N}]+|\s+|./gsu;
const PLACE = '\ufffc';
const straight = (s: string) => s.replace(/[‘’]/g, "'").replace(/[“”]/g, '"');
/** How LaTeX writes what is drawn as one character. */
const LIGATURES: Record<string, string> = {
  "'": '’',
  '`': '‘',
  '~': '\u00a0',
};

/** A text's characters came one by one from the source. */
function isExact(text: string, src: Range, source: string): boolean {
  if (src.end - src.start !== text.length) return false;
  for (let i = 0; i < text.length; i++) {
    const [c, t] = [source[src.start + i], text[i]];
    if (c !== t && LIGATURES[c] !== t && !(/\s/.test(c) && /\s/.test(t)))
      return false;
  }
  return true;
}

/** Add a range, joined to the last when it goes on from there. */
function extend(pieces: Range[], r: Range) {
  const last = pieces.at(-1);
  if (last && r.start === last.end) last.end = r.end;
  else if (!last || r.start !== last.start || r.end !== last.end)
    pieces.push({ ...r });
}

/** The paragraphs' tokens, with a mark after each. Outer spaces don't count. */
export function tokenize(paras: WordPara[], source: string | null): Token[] {
  const out: Token[] = [];
  paras.forEach((p, para) => {
    const text = p.spans
      .map((s) => (s.kind === 'text' ? s.text : PLACE))
      .join('');
    /** Each character's span, and where the span starts. */
    const owner: { span: Span; from: number }[] = [];
    for (const span of p.spans) {
      const from = owner.length;
      for (let i = 0; i < lengthOf(span); i++) owner.push({ span, from });
    }
    const exact = new Map(
      source === null
        ? []
        : p.spans
            .filter((s) => s.src)
            .map((s) => [s, isExact(s.text, s.src!, source)])
    );
    const from = text.length - text.trimStart().length;
    const to = text.trimEnd().length;
    for (const m of text.slice(0, to).matchAll(TOKEN)) {
      const at: [number, number] = [m.index, m.index + m[0].length];
      if (at[0] < from) continue;
      const { span } = owner[at[0]];
      let pieces: Range[] | null = [];
      let atom: Range | undefined;
      for (let i = at[0]; i < at[1] && pieces; i++) {
        const { span: s, from: start } = owner[i];
        if (!s.src) pieces = null;
        else if (s.kind === 'text' && exact.get(s)) {
          const a = s.src.start + i - start;
          extend(pieces, { start: a, end: a + 1 });
        } else {
          if (s.kind === 'text' && s.text.length > 1) atom = s.src;
          extend(pieces, s.src);
        }
      }
      out.push({
        key:
          span.kind !== 'text'
            ? `${span.kind}:${span.kind === 'math' ? span.text : ''}`
            : /^\s/.test(m[0])
              ? ' '
              : straight(m[0]),
        para,
        at,
        kind:
          span.kind !== 'text'
            ? span.kind
            : /^\s/.test(m[0])
              ? 'space'
              : 'word',
        pieces,
        ...(atom ? { atom } : {}),
      });
    }
    out.push({
      key: p.cell ? '¤' : '¶',
      para,
      at: [to, to],
      kind: p.cell ? 'cell' : 'mark',
      pieces: null,
    });
  });
  return out;
}

/** Paragraphs this alike are the same one, edited. */
const ALIKE = 0.4;
/** Most pairs of paragraphs to compare for likeness. */
const MAX_PAIRS = 250_000;

type Bag = Map<string, number>;
const bagOf = (tokens: Token[]): Bag => {
  const bag: Bag = new Map();
  for (const t of tokens)
    if (t.kind !== 'space' && t.kind !== 'mark' && t.kind !== 'cell')
      bag.set(t.key, (bag.get(t.key) ?? 0) + 1);
  return bag;
};
const sizeOf = (b: Bag) => [...b.values()].reduce((x, y) => x + y, 0);

/** The share of the shorter paragraph's words the other has too. */
function likeness(a: Bag, b: Bag): number {
  let both = 0;
  for (const [k, n] of a) both += Math.min(n, b.get(k) ?? 0);
  const least = Math.min(sizeOf(a), sizeOf(b));
  return least ? both / least : 0;
}

/** Pairs of alike paragraphs, in order in both: the best total likeness. */
function pairs(a: Bag[], b: Bag[]): [number, number][] {
  if (a.length * b.length > MAX_PAIRS) return [];
  const w = b.length + 1;
  const best = new Float64Array((a.length + 1) * w);
  const like = new Float64Array((a.length + 1) * w);
  for (let i = a.length - 1; i >= 0; i--)
    for (let j = b.length - 1; j >= 0; j--) {
      const l = likeness(a[i], b[j]);
      like[i * w + j] =
        l >= ALIKE ? l * Math.min(sizeOf(a[i]), sizeOf(b[j])) : 0;
      best[i * w + j] = Math.max(
        best[(i + 1) * w + j],
        best[i * w + j + 1],
        like[i * w + j] && like[i * w + j] + best[(i + 1) * w + j + 1]
      );
    }
  const out: [number, number][] = [];
  let [i, j] = [0, 0];
  while (i < a.length && j < b.length) {
    const here = best[i * w + j];
    if (
      like[i * w + j] &&
      here === like[i * w + j] + best[(i + 1) * w + j + 1]
    ) {
      out.push([i, j]);
      i++;
      j++;
    } else if (here === best[(i + 1) * w + j]) i++;
    else j++;
  }
  return out;
}

/** Split into paragraphs, each with its mark. */
function paragraphs(tokens: Token[]): Token[][] {
  const out: Token[][] = [];
  let from = 0;
  tokens.forEach((t, i) => {
    if (t.kind !== 'mark' && t.kind !== 'cell') return;
    out.push(tokens.slice(from, i + 1));
    from = i + 1;
  });
  return out;
}

/** Where the tokens differ. */
export function compareTokens(a: Token[], b: Token[]): Hunk[] {
  const [pa, pb] = [paragraphs(a), paragraphs(b)];
  const startsOf = (ps: Token[][]) => {
    const at = [0];
    for (const p of ps) at.push(at.at(-1)! + p.length);
    return at;
  };
  const [atA, atB] = [startsOf(pa), startsOf(pb)];
  const lineOf = (p: Token[]) => p.map((t) => t.key).join('\u0001');
  const gaps = diffLists(pa.map(lineOf), pb.map(lineOf)) ?? [
    { a: [0, pa.length], b: [0, pb.length] } as Hunk,
  ];
  const out: Hunk[] = [];
  const words = (a0: number, a1: number, b0: number, b1: number) => {
    const [i, j] = [atA[a0], atB[b0]];
    const x = a.slice(i, atA[a1]).map((t) => t.key);
    const y = b.slice(j, atB[b1]).map((t) => t.key);
    const hunks = diffLists(x, y, (k) => k === ' ') ?? [
      { a: [0, x.length], b: [0, y.length] } as Hunk,
    ];
    for (const h of hunks)
      out.push({
        a: [h.a[0] + i, h.a[1] + i],
        b: [h.b[0] + j, h.b[1] + j],
      });
  };
  for (const g of gaps) {
    const x = pa.slice(...g.a).map(bagOf);
    const y = pb.slice(...g.b).map(bagOf);
    const found = pairs(x, y);
    // Each pair takes the unpaired paragraphs around it that are like it (a
    // paragraph was split, or two joined), and any others after it.
    let [i, j] = [0, 0];
    found.forEach(([pi, pj], k) => {
      let [ni, nj] = found[k + 1] ?? [x.length, y.length];
      const next = found[k + 1];
      if (next) {
        while (ni > pi + 1 && likeness(x[ni - 1], y[next[1]]) >= ALIKE) ni--;
        while (nj > pj + 1 && likeness(y[nj - 1], x[next[0]]) >= ALIKE) nj--;
      }
      words(g.a[0] + i, g.a[0] + ni, g.b[0] + j, g.b[0] + nj);
      [i, j] = [ni, nj];
    });
    if (!found.length) words(...g.a, ...g.b);
  }
  return out;
}

/** For each of `b`'s tokens, the one of `a` it is; -1 for a new one. */
export function matches(hunks: Hunk[], length: number): number[] {
  const out: number[] = [];
  let [i, j] = [0, 0];
  for (const h of hunks) {
    while (j < h.b[0]) {
      out.push(i++);
      j++;
    }
    while (j < h.b[1]) {
      out.push(-1);
      j++;
    }
    i = h.a[1];
  }
  while (j++ < length) out.push(i++);
  return out;
}
