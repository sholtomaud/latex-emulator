/**
 * A co-author's changes as edits to the LaTeX (ADR 0045). Only prose comes
 * back: what LaTeX makes (numbers, citations, equations, tables) is left for
 * the author, with a note of what the co-author wanted. Every edit keeps the
 * source's braces and dollars paired. Pure.
 */
import type { TextEdit } from '../changes/changes.ts';
import type { Hunk } from '../changes/diff.ts';
import { escapeProse } from '../convert/symbols.ts';
import type { Range } from '../latex/source.ts';
import type { Token } from './compare.ts';
import { lengthOf } from './reader.ts';
import type { Span, Who, WordPara } from './reader.ts';

export interface WordEdit {
  /** In document order; together they are one change. */
  edits: TextEdit[];
  by: Who | null;
}

/** A change left for the author to make. */
export interface ByHand {
  /** Where it would go; empty when it can't be told. */
  at: Range;
  old: string;
  text: string;
  reason: string;
  by: Who | null;
}

export interface Side {
  paras: WordPara[];
  tokens: Token[];
}

interface Input {
  source: string;
  base: Side;
  word: Side;
  hunks: Hunk[];
  /** The text of new footnotes, by id. */
  noteText?: Map<string, string>;
}

/** Where the paragraphs of a style may be followed by a new one. */
const PROSE = /^(BodyText|BodyTextFirst|Abstract|ListParagraph|Heading[1-3])$/;
const isList = (p: WordPara) => p.style === 'ListParagraph';
const HEADING = /^heading ?([1-3])$/i;
const COMMANDS = ['\\section', '\\subsection', '\\subsubsection'];

/** What opens a paragraph's source before its text. */
const BEFORE =
  /(?:\\(?:sub){0,2}section\*?(?:\[[^\]\n]*\])?\{|\\item(?:\[[^\]\n]*\])?|\\noindent|\\par)[ \t]*$/;
const STYLED =
  /\\(?:emph|textbf|textit|textsl|textsc|texttt|textsf|textrm|underline)\{$/;

/** The braces and dollars pair up, without closing any opened before. */
export function isBalanced(s: string): boolean {
  let depth = 0;
  let maths = 0;
  for (const m of s.matchAll(/\\[\s\S]|%[^\n]*|[{}$]/g)) {
    if (m[0] === '{') depth++;
    else if (m[0] === '}' && --depth < 0) return false;
    else if (m[0] === '$') maths ^= 1;
    else if (m[0] === '\\(' || m[0] === '\\[') maths++;
    else if (m[0] === '\\)' || m[0] === '\\]') maths--;
  }
  return depth === 0 && maths === 0 && !unpairedEnvironment(s);
}

function unpairedEnvironment(s: string): boolean {
  const open: string[] = [];
  for (const [, what, name] of s.matchAll(/\\(begin|end)\{([^}]*)\}/g))
    if (what === 'begin') open.push(name);
    else if (open.pop() !== name) return true;
  return open.length > 0;
}

/** The spans' characters from `from` to `to`. */
export function cutSpans(p: WordPara, from: number, to: number): Span[] {
  const out: Span[] = [];
  let at = 0;
  for (const s of p.spans) {
    const end = at + lengthOf(s);
    if (at < to && end > from)
      out.push(
        s.kind === 'text'
          ? { ...s, text: s.text.slice(Math.max(0, from - at), to - at) }
          : s
      );
    at = end;
  }
  return out;
}

const formatAt = ({ paras }: Side, t: Token | undefined) => {
  const [s] = t ? cutSpans(paras[t.para], t.at[0], t.at[0] + 1) : [];
  return s ? `${s.bold ? 'b' : ''}${s.italic ? 'i' : ''}` : '';
};

const plainOf = (side: Side, tokens: Token[]) =>
  tokens
    .map((t) =>
      t.kind === 'mark' || t.kind === 'cell'
        ? ' ¶ '
        : cutSpans(side.paras[t.para], ...t.at)
            .map((s) =>
              s.kind === 'text' || s.kind === 'math' ? s.text : `[${s.kind}]`
            )
            .join('')
    )
    .join('')
    .replace(/\s+/g, ' ')
    .trim();

class Placer {
  private in: Input;
  /** The base's formulas and citations by their text, to find moved ones. */
  private known = new Map<string, string | null>();
  /** Its whole paragraphs, for moved ones. */
  private moved = new Map<string, string>();
  edits: WordEdit[] = [];
  byHand: ByHand[] = [];

  constructor(input: Input) {
    this.in = input;
    const { base, source } = input;
    let atom: Token[] = [];
    const flush = () => {
      if (!atom.length) return;
      const range = atom[0].atom!;
      const text = plainOf(base, atom);
      // A bare number could be anyone's.
      if (text.length > 2 && !/^\d+$/.test(text)) this.know(text, range);
      atom = [];
    };
    for (const t of base.tokens) {
      if (atom.length && t.atom?.start !== atom[0].atom!.start) flush();
      if (t.atom) atom.push(t);
      if (t.kind === 'math' && t.pieces) this.know(t.key, t.pieces[0]);
    }
    flush();
    base.paras.forEach((_, i) => {
      const words = this.wordsOf(i);
      const all = this.span(words);
      const text = plainOf(base, words);
      if (all && words.length > 8)
        this.moved.set(text, source.slice(all.start, all.end));
    });
  }

  private know(text: string, r: Range) {
    const src = this.in.source.slice(r.start, r.end);
    const known = this.known.get(text);
    this.known.set(text, known === undefined || known === src ? src : null);
  }

  /** A paragraph's tokens without its mark. */
  private wordsOf(para: number): Token[] {
    return this.in.base.tokens.filter(
      (t) => t.para === para && t.kind !== 'mark' && t.kind !== 'cell'
    );
  }

  /** All of the tokens' source as one range, when that is well-formed. */
  private span(tokens: Token[]): Range | null {
    const pieces = tokens.flatMap((t) => t.pieces ?? []);
    if (!pieces.length || tokens.some((t) => t.kind === 'word' && !t.pieces))
      return null;
    const start = Math.min(...pieces.map((p) => p.start));
    const end = Math.max(...pieces.map((p) => p.end));
    return isBalanced(this.in.source.slice(start, end)) ? { start, end } : null;
  }

  run() {
    for (const h of this.in.hunks) this.hunk(this.atStart(h));
  }

  /**
   * "Next¶" put before a paragraph is "¶Next" put after the one before it:
   * the same change, read the second way.
   */
  private atStart(h: Hunk): Hunk {
    const { base, word } = this.in;
    let { a, b } = h;
    while (
      a[0] === a[1] &&
      a[0] > 0 &&
      word.tokens[b[1] - 1]?.key === '¶' &&
      base.tokens[a[0] - 1].key === '¶' &&
      word.tokens[b[0] - 1]?.key === '¶' &&
      word.tokens[b[0]]?.key !== '¶'
    ) {
      a = [a[0] - 1, a[1] - 1];
      b = [b[0] - 1, b[1] - 1];
    }
    return { a, b };
  }

  private hunk(h: Hunk) {
    const { base, word, source } = this.in;
    const gone = base.tokens.slice(...h.a);
    const added = word.tokens.slice(...h.b);
    const by = this.whoOf(h, added);
    const refuse = (reason: string) =>
      this.byHand.push({
        at: this.near(h),
        old: plainOf(base, gone),
        text: plainOf(word, added),
        reason,
        by,
      });

    if ([...gone, ...added].some((t) => t.kind === 'cell'))
      return refuse('it changes the shape of a table');
    // What a command drew goes as a whole or not at all.
    const before = base.tokens[h.a[0] - 1]?.atom?.start;
    const after = base.tokens[h.a[1]]?.atom?.start;
    const cut = gone.some(
      (t) => t.atom && (t.atom.start === before || t.atom.start === after)
    );
    if (cut || (!gone.length && before !== undefined && before === after))
      return refuse('LaTeX makes this text from a command');
    // Its number goes with a heading that is deleted.
    const isWhole = (para: number) =>
      !added.length &&
      gone.filter((t) => t.para === para && t.kind !== 'mark').length ===
        this.wordsOf(para).length;
    if (gone.some((t) => t.kind === 'word' && !t.pieces && !isWhole(t.para)))
      return refuse('LaTeX makes this text itself');
    if (
      gone.some(
        (t) =>
          t.kind === 'math' &&
          (base.paras[t.para].style === 'Equation' ||
            added.some((n) => n.kind === 'math' && !this.known.get(n.key)))
      )
    )
      return refuse('it changes an equation');

    const lines: Token[][] = [[]];
    for (const t of added)
      if (t.kind === 'mark') lines.push([]);
      else lines.at(-1)!.push(t);
    const texts: string[] = [];
    // Text goes in beside a word that has the same format, inside its braces.
    const [p, q] = [base.tokens[h.a[0] - 1], base.tokens[h.a[1]]];
    const inherited = gone.length
      ? formatAt(base, gone.find((t) => t.kind === 'word') ?? gone[0])
      : null;
    const formats = added
      .filter((t) => t.kind === 'word')
      .map((t) => formatAt(word, t));
    const same = formats.every((f) => f === formats[0]);
    let point: number | null = null;
    let outer = inherited ?? '';
    if (!gone.length && lines.length === 1) {
      const wanted = formats[0] ?? formatAt(base, p);
      const side = (t: Token | undefined, end: boolean) =>
        t && t.kind !== 'mark' && t.kind !== 'cell' && t.pieces
          ? end
            ? t.pieces.at(-1)!.end
            : t.pieces[0].start
          : null;
      const [left, right] = [side(p, true), side(q, false)];
      if (left !== null && same && formatAt(base, p) === wanted) {
        point = left;
        outer = wanted;
      } else if (right !== null && same && formatAt(base, q) === wanted) {
        point = right;
        outer = wanted;
      } else {
        point = left ?? right;
        if (left !== null && formatAt(base, p))
          while (source[point!] === '}') point!++;
      }
      if (point === null) return refuse('its place in the LaTeX is not clear');
    }
    for (const line of lines) {
      const latex = this.latex(line, outer);
      if (latex === null) return refuse('it adds an equation or a figure');
      texts.push(latex);
    }

    if (!gone.length && lines.length > 1)
      return this.paragraphs(h, texts, by, refuse);
    if (point !== null) {
      let [text] = texts;
      if (/\\[a-zA-Z]+$/.test(source.slice(0, point)) && /^[a-z ]/i.test(text))
        text = `{}${text}`;
      return this.make([{ start: point, end: point, text }], by, refuse);
    }

    const pieces = this.pieces(gone, !added.length);
    if (!pieces.length)
      return added.length
        ? refuse('its place in the LaTeX is not clear')
        : undefined;
    const text = texts
      .map((t, i) => (i ? this.separator(added, i) + t : t))
      .join('');
    this.make(
      pieces.map((r, i) => ({ ...r, text: i ? '' : text })),
      by,
      refuse
    );
  }

  /** The source ranges to replace, as few as leave it well-formed. */
  private pieces(gone: Token[], deleting: boolean): Range[] {
    const { base, source } = this.in;
    const out: Range[] = [];
    const add = (r: Range) => {
      const last = out.at(-1);
      if (last && r.start <= last.start && r.end >= last.end) out.pop();
      else if (last && r.end <= last.end) return;
      else if (last && /^\s*$/.test(source.slice(last.end, r.start))) {
        last.end = r.end;
        return;
      }
      out.push({ ...r });
    };
    let line: Token[] = [];
    const flush = () => {
      if (!line.length) return;
      const [{ para }] = line;
      const whole = line.length === this.wordsOf(para).length;
      const all = this.span(line.filter((t) => !whole || t.pieces));
      const ranges = all ? [all] : line.flatMap((t) => t.pieces ?? []);
      for (const r of ranges) add(deleting ? this.widen(r, whole) : r);
      line = [];
    };
    for (const [i, t] of gone.entries()) {
      if (t.kind !== 'mark') {
        line.push(t);
        continue;
      }
      flush();
      // Joining two paragraphs: only blank lines may be between them.
      const end = this.wordsOf(t.para).at(-1)?.pieces?.at(-1)?.end;
      const next = base.tokens.find((x) => x.para === t.para + 1);
      const start = next?.pieces?.[0].start;
      if (end === undefined || start === undefined || end > start) continue;
      const partly = i + 1 < gone.length || gone.length === 1;
      if (partly && /^\s*$/.test(source.slice(end, start)))
        add({ start: end, end: start });
    }
    flush();
    return out;
  }

  /** Take the \emph{…}, \item or \section{…} with all that was in it. */
  private widen(r: Range, whole: boolean): Range {
    const { source } = this.in;
    let { start, end } = r;
    for (;;) {
      const open = STYLED.exec(source.slice(Math.max(0, start - 20), start));
      if (!open || source[end] !== '}') break;
      start -= open[0].length;
      end++;
    }
    if (!whole) return { start, end };
    const open = BEFORE.exec(source.slice(0, start));
    if (!open) return { start, end };
    if (!open[0].includes('section')) return { start: open.index, end };
    const close = /^\}(?:\s*\\label\{[^}]*\})?/.exec(source.slice(end));
    return close
      ? { start: open.index, end: end + close[0].length }
      : { start, end };
  }

  /** New paragraphs between two of the base's. */
  private paragraphs(
    h: Hunk,
    texts: string[],
    by: Who | null,
    refuse: (reason: string) => void
  ): void {
    const { base, word, source } = this.in;
    const added = word.tokens.slice(...h.b);
    const prev = base.tokens[h.a[0] - 1];
    const next = base.tokens[h.a[0]];
    const all = texts.map((t, i) => (i ? this.separator(added, i) + t : t));
    // Inside a paragraph: it was split.
    if (prev?.pieces && next?.pieces && prev.para === next.para) {
      const [start, end] = [prev.pieces.at(-1)!.end, next.pieces[0].start];
      const text = all.join('').replace(/^ | $/g, '');
      if (/^\s*$/.test(source.slice(start, end)))
        return this.make([{ start, end, text }], by, refuse);
      return refuse('its place in the LaTeX is not clear');
    }
    const before = prev && base.paras[prev.para];
    const after = base.paras[(prev?.para ?? -1) + 1];
    const first = word.paras[added.find((t) => t.kind !== 'mark')?.para ?? 0];
    const leaves = before && isList(before) && first && !isList(first);
    if (before && PROSE.test(before.style) && !before.cell && !leaves) {
      let end = prev.pieces?.at(-1)?.end;
      if (end !== undefined) {
        while (source[end] === '}') end++;
        end += /^\s*\\label\{[^}]*\}/.exec(source.slice(end))?.[0].length ?? 0;
        if (/^[ \t]*(?:%.*)?(?:\n|$|\\end|\\par)/.test(source.slice(end)))
          return this.make(
            [{ start: end, end, text: all.join('') }],
            by,
            refuse
          );
      }
    }
    // After a table, a figure or a list: before what comes next instead.
    const q = after && this.wordsOf((prev?.para ?? -1) + 1)[0];
    if (after && PROSE.test(after.style) && !isList(after)) {
      let start = this.wordsOf((prev?.para ?? -1) + 1).find((t) => t.pieces)
        ?.pieces?.[0].start;
      if (q && start !== undefined) {
        start -= BEFORE.exec(source.slice(0, start))?.[0].length ?? 0;
        if (/(?:^|\n)[ \t]*$/.test(source.slice(0, start)))
          return this.make(
            [{ start, end: start, text: `${all.join('').trim()}\n\n` }],
            by,
            refuse
          );
      }
    }
    refuse('its place in the LaTeX is not clear');
  }

  /** What goes before the i-th new line: a blank line, or an \item. */
  private separator(added: Token[], i: number): string {
    const mark = added.filter((t) => t.kind === 'mark')[i - 1];
    const { paras } = this.in.word;
    const here = paras[mark.para + 1];
    return here && isList(here) && isList(paras[mark.para])
      ? '\n\\item '
      : '\n\n';
  }

  /** New text as LaTeX; null for what we can't write. */
  private latex(line: Token[], outer: string): string | null {
    const { word, noteText } = this.in;
    if (!line.length) return '';
    const p = word.paras[line[0].para];
    const from = line[0].at[0];
    const whole = from === firstChar(p) && line.at(-1)!.at[1] >= lastChar(p);
    const moved = whole && this.moved.get(plainOf(word, line));
    if (moved) return moved;
    const heading = whole ? HEADING.exec(p.style) : null;
    let out = '';
    for (const s of cutSpans(p, from, line.at(-1)!.at[1])) {
      if (s.kind === 'math') {
        const tex = this.known.get(`math:${s.text}`);
        if (!tex) return null;
        out += tex;
      } else if (s.kind === 'image') return null;
      else if (s.kind === 'note')
        out += `\\footnote{${escapeProse(noteText?.get(s.text) ?? '')}}`;
      else {
        let text = this.prose(s.text.replace(/\s+/g, ' '));
        const [head, body, tail] = /^( *)(.*?)( *)$/s.exec(text)!.slice(1);
        if (body && !heading) {
          let inner = body;
          if (s.italic && !outer.includes('i')) inner = `\\emph{${inner}}`;
          if (s.bold && !outer.includes('b')) inner = `\\textbf{${inner}}`;
          text = head + inner + tail;
        }
        out += text;
      }
    }
    return heading ? `${COMMANDS[Number(heading[1]) - 1]}{${out.trim()}}` : out;
  }

  /** Prose with the citations it repeats from the base as commands. */
  private prose(text: string): string {
    let found: [number, string] | null = null;
    for (const [known, src] of this.known) {
      if (!src || known.startsWith('math:')) continue;
      const at = text.indexOf(known);
      if (at >= 0 && (!found || known.length > found[1].length))
        found = [at, known];
    }
    if (!found) return escapeProse(text);
    const [at, known] = found;
    return (
      this.prose(text.slice(0, at)) +
      this.known.get(known) +
      this.prose(text.slice(at + known.length))
    );
  }

  private make(
    edits: TextEdit[],
    by: Who | null,
    refuse: (reason: string) => void
  ): void {
    const { source } = this.in;
    const kept = edits.filter((e) => source.slice(e.start, e.end) !== e.text);
    if (
      kept.some(
        (e) => !isBalanced(source.slice(e.start, e.end)) || !isBalanced(e.text)
      )
    )
      return refuse('it reaches across LaTeX commands');
    if (kept.length) this.edits.push({ edits: kept, by });
  }

  /** The author of the change: of its new text, or of a deletion there. */
  private whoOf(h: Hunk, added: Token[]): Who | null {
    const { word } = this.in;
    for (const t of added) {
      const by = cutSpans(word.paras[t.para], ...t.at).find((s) => s.by)?.by;
      if (by) return by;
    }
    const at = word.tokens[h.b[0]] ?? word.tokens.at(-1);
    if (!at) return null;
    const cuts = word.paras[at.para].cuts ?? [];
    // A deletion is beside the space or the word it left.
    const beside = cuts.find((c) => Math.abs(c.at - at.at[0]) <= 1);
    return beside?.by ?? null;
  }

  /** The source nearest to a change that couldn't be made. */
  private near(h: Hunk): Range {
    const { tokens } = this.in.base;
    const inside = tokens.slice(...h.a).flatMap((t) => t.pieces ?? []);
    if (inside.length)
      return {
        start: Math.min(...inside.map((p) => p.start)),
        end: Math.max(...inside.map((p) => p.end)),
      };
    return nearest(tokens, h.a[0]);
  }
}

const firstChar = (p: WordPara) => {
  const text = p.spans.map((s) => (s.kind === 'text' ? s.text : '\ufffc'));
  const all = text.join('');
  return all.length - all.trimStart().length;
};
const lastChar = (p: WordPara) =>
  p.spans
    .map((s) => (s.kind === 'text' ? s.text : '\ufffc'))
    .join('')
    .trimEnd().length;

/** The word with a source that is nearest to token `i`. */
export function nearest(tokens: Token[], i: number): Range {
  for (let d = 0; d < tokens.length; d++)
    for (const t of [tokens[i - 1 - d], tokens[i + d]])
      if (t?.pieces && t.kind !== 'space') return { ...t.pieces[0] };
  return { start: 0, end: 0 };
}

/** The co-author's changes, as edits to the source and as notes. */
export function wordEdits(input: Input): {
  edits: WordEdit[];
  byHand: ByHand[];
} {
  const placer = new Placer(input);
  placer.run();
  return { edits: placer.edits, byHand: placer.byHand };
}
