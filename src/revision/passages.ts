/**
 * What changed between two versions, passage by passage (ADR 0044): the
 * list a reviewer's point is linked to, and what the response letter
 * quotes. Read from the marked-up page, so references and citations are
 * as printed. Pure.
 */
import { escapeProse } from '../convert/symbols.ts';
import type { HChild, HElement } from '../render/hnode.ts';
import { textOf } from '../render/sources.ts';
import { diffTrees } from './tree-diff.ts';
import type { RevisionSide } from './tree-diff.ts';

/** A passage as it is remembered: its text before and after. */
export interface PassageRef {
  old: string;
  text: string;
}

export interface Passage extends PassageRef {
  kind: 'added' | 'deleted' | 'changed';
  /** "Section 2, “Methods”", or '' before the first heading. */
  where: string;
  /** The new text (or the deleted one) around what changed. */
  shown: string;
  /** What the letter quotes: the new text, or the deleted one, as LaTeX. */
  latex: string;
}

/** The words kept around a change when a long passage is quoted. */
const CONTEXT = 20;

/** Text as LaTeX, with formulas between dollars left as they are. */
export function proseLatex(text: string): string {
  return text
    .split(/(\$[^\s$](?:[^$\n]*[^\s$])?\$(?!\d))/)
    .map((part, i) => (i % 2 ? part : escapeProse(part)))
    .join('');
}

type Mark = 'del' | 'ins' | '';
interface Bit {
  text: string;
  mark: Mark;
}

const has = (el: HElement, cls: string) =>
  (el.attrs.class ?? '').split(' ').includes(cls);
const markOf = (el: HElement): Mark =>
  has(el, 'rev-del') ? 'del' : has(el, 'rev-ins') ? 'ins' : '';

const SKIP = ['item-label', 'footnote-mark', 'eqno', 'secnum'];

/** The text of `nodes`, in runs of the same mark. */
function bits(
  nodes: HChild[],
  sources: { del: string; new: string },
  mark: Mark = ''
): Bit[] {
  return nodes.flatMap((n): Bit[] => {
    const text = textOf(n);
    if (text !== null) return [{ text, mark }];
    const el = n as HElement;
    const own = markOf(el) || mark;
    if (SKIP.some((c) => has(el, c))) return [];
    if (el.tag === 'br') return [{ text: ' ', mark: own }];
    if (has(el, 'math-display')) return [{ text: '[equation]', mark: own }];
    if (el.tag === 'math' && el.range) {
      const src = own === 'del' ? sources.del : sources.new;
      const tex = src
        .slice(el.range.start, el.range.end)
        .replace(/^(\$|\\\()|(\$|\\\))$/g, '')
        .replace(/\s+/g, ' ')
        .trim();
      return [{ text: `$${tex}$`, mark: own }];
    }
    return bits(el.children, sources, own);
  });
}

const tidy = (s: string) => s.replace(/\s+/g, ' ').trim();
const read = (list: Bit[], without: Mark) =>
  tidy(
    list
      .filter((b) => b.mark !== without)
      .map((b) => b.text)
      .join('')
  );

/** The new text, without stretches far from any change. */
function excerpt(list: Bit[]): string {
  const words: { text: string; near: boolean }[] = [];
  const changed: [number, number][] = [];
  for (const b of list) {
    const from = words.length;
    if (b.mark !== 'del')
      for (const text of b.text.match(/\s+|\S+/g) ?? [])
        words.push({ text, near: false });
    if (b.mark) changed.push([from, words.length]);
  }
  for (const [from, to] of changed)
    for (
      let i = Math.max(0, from - 2 * CONTEXT);
      i < Math.min(words.length, to + 2 * CONTEXT);
      i++
    )
      words[i].near = true;
  let out = '';
  let cut = false;
  for (const w of words) {
    if (w.near) out += w.text;
    else if (!cut) out += ' … ';
    cut = !w.near;
  }
  return tidy(out);
}

const marks = (n: HChild): boolean =>
  textOf(n) === null &&
  (markOf(n as HElement) !== '' || (n as HElement).children.some(marks));

/** Containers looked into for the passages they hold. */
const HOLDS = new Set([
  'article',
  'section',
  'ul',
  'ol',
  'li',
  'blockquote',
  'header',
  'div',
  'table',
  'tbody',
]);
const WHOLE = ['math-display', 'title', 'authors', 'date', 'alg-line'];

export function revisedPassages(a: RevisionSide, b: RevisionSide): Passage[] {
  const sources = { del: a.source, new: b.source };
  const out: Passage[] = [];
  let where = '';

  const add = (el: HElement, mark: Mark) => {
    const list = bits(
      el.tag === 'tr' ? el.children.flatMap((c) => [c, ' ']) : [el],
      sources,
      mark
    );
    const whole = markOf(el) || mark;
    const old = whole === 'ins' ? '' : read(list, 'ins');
    const text = whole === 'del' ? '' : read(list, 'del');
    if (old === text && old !== '[equation]') return;
    const shown = !text ? old : whole ? text : excerpt(list);
    out.push({
      kind: !old ? 'added' : !text ? 'deleted' : 'changed',
      where,
      old,
      text,
      shown,
      latex: proseLatex(shown),
    });
  };

  const visit = (el: HElement, mark: Mark) => {
    const own = markOf(el) || mark;
    if (/^h[234]$/.test(el.tag) && own !== 'del') {
      const number = el.children.find(
        (c) => textOf(c) === null && has(c as HElement, 'secnum')
      ) as HElement | undefined;
      const title = read(bits([el], sources), 'del');
      const n = number?.children.map(textOf).join('').replace(/\.$/, '');
      where = n ? `Section ${n}, “${title}”` : `“${title}”`;
    }
    if (!own && !el.children.some(marks)) return;
    // Generated from the headings, which are listed themselves.
    if (has(el, 'toc')) return;
    const holds =
      HOLDS.has(el.tag) &&
      !WHOLE.some((c) => has(el, c)) &&
      el.children.length > 0 &&
      el.children.every((c) => textOf(c) === null);
    if (holds) for (const c of el.children) visit(c as HElement, own);
    else add(el, mark);
  };
  visit(diffTrees(a, b), '');
  return out;
}

/** The passage a remembered one is now: the same, or the same on one side. */
export function findPassage(
  passages: Passage[],
  ref: PassageRef
): Passage | null {
  return (
    passages.find((p) => p.old === ref.old && p.text === ref.text) ??
    passages.find((p) => p.old !== '' && p.old === ref.old) ??
    passages.find((p) => p.text !== '' && p.text === ref.text) ??
    null
  );
}
