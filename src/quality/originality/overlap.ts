/**
 * Words the document shares with other texts (#111, ADR 0064): runs of the
 * same words in the same order, a changed word here and there included.
 * Pure, and nothing is sent anywhere.
 */
import { walk } from '../../render/bibliography.ts';
import { citeKeyRanges } from '../../references/cite-check.ts';
import { proseRuns } from '../../latex/lint/prose.ts';
import { parse } from '../../latex/parser/parser.ts';
import { stems } from '../../literature/find.ts';
import type { Passage } from '../../literature/recall/passages.ts';
import { bodyRange } from '../parts.ts';
import type { Range } from '../../latex/source.ts';

/** A text to compare with. */
export interface OtherText {
  /** Its citation key, or '' when it isn't in the library. */
  key: string;
  /** “Lee 2001” */
  name: string;
  passages: Passage[];
}

export interface Overlap extends Range {
  /** Words that are the same. */
  words: number;
  /** All of them are, in the same order. */
  exact: boolean;
  key: string;
  name: string;
  page: number | null;
  quoted: boolean;
  /** The paragraph cites the text. */
  cited: boolean;
}

/** This many words in a row are looked up. */
const SHINGLE = 5;
/** A run of fewer words is how people write, not a copy. */
export const MIN_WORDS = 10;
/** Of those, words that carry meaning. */
const MIN_CONTENT = 4;
/** Words changed, added or left out between two shared stretches. */
const MAX_GAP = 2;
/** A phrase this common in the document leads nowhere. */
const MAX_PLACES = 20;

interface Word {
  word: string;
  start: number;
  end: number;
}

const WORD = /[\p{L}\p{N}]+(?:['’][\p{L}]+)*/gu;
const bare = (word: string) =>
  word
    .normalize('NFD')
    .replace(/[\p{M}'’]/gu, '')
    .toLowerCase();

const wordsIn = (text: string, at = 0): Word[] =>
  [...text.matchAll(WORD)].map((m) => ({
    word: bare(m[0]),
    start: at + m.index,
    end: at + m.index + m[0].length,
  }));

/** The document, read once and compared with many texts. */
export class Manuscript {
  private source: string;
  private words: Word[];
  /** Where each run of SHINGLE words starts. */
  private places = new Map<string, number[]>();
  private cites: { key: string; start: number }[];

  constructor(source: string) {
    this.source = source;
    const { root } = parse(source);
    const body = bodyRange(source);
    const references: Range[] = [];
    walk(root.children, (n) => {
      if (n.kind === 'environment' && n.name === 'thebibliography')
        references.push(n.range);
    });
    this.words = proseRuns(root)
      .flat()
      .flatMap((n) => {
        const { start, end } = n.range;
        return n.kind !== 'text' ||
          start < body.start ||
          end > body.end ||
          references.some((r) => start >= r.start && end <= r.end)
          ? []
          : wordsIn(source.slice(start, end), start);
      })
      .sort((a, b) => a.start - b.start);
    for (let i = 0; i + SHINGLE <= this.words.length; i++) {
      const shingle = join(this.words, i);
      const at = this.places.get(shingle);
      if (at) at.push(i);
      else this.places.set(shingle, [i]);
    }
    this.cites = citeKeyRanges(source).map(({ key, start }) => ({
      key: key.toLowerCase(),
      start,
    }));
  }

  /** The stretches this text shares, in the document's order. */
  compare(other: OtherText): Overlap[] {
    const theirs: (Word & { page: number | null })[] = other.passages.flatMap(
      ({ text, page }) => wordsIn(text).map((w) => ({ ...w, page }))
    );
    interface Run {
      from: number;
      to: number;
      theirsFrom: number;
      theirsTo: number;
      same: number;
    }
    const runs: Run[] = [];
    let open: Run[] = [];
    for (let j = 0; j + SHINGLE <= theirs.length; j++) {
      open = open.filter((r) => j <= r.theirsTo + MAX_GAP);
      const places = this.places.get(join(theirs, j));
      if (!places || places.length > MAX_PLACES) continue;
      for (const i of places) {
        const run = open.find(
          (r) =>
            i > r.to - SHINGLE &&
            i <= r.to + MAX_GAP &&
            j > r.theirsTo - SHINGLE &&
            // Within a stretch both sides move on together.
            (i >= r.to ? j >= r.theirsTo : i - r.to === j - r.theirsTo)
        );
        if (run) {
          run.same += i + SHINGLE - Math.max(i, run.to);
          run.to = i + SHINGLE;
          run.theirsTo = j + SHINGLE;
        } else {
          const start = {
            from: i,
            to: i + SHINGLE,
            theirsFrom: j,
            theirsTo: j + SHINGLE,
            same: SHINGLE,
          };
          runs.push(start);
          open.push(start);
        }
      }
    }
    return withoutRepeats(
      runs
        .filter(
          (r) =>
            r.same >= MIN_WORDS &&
            stems(
              this.words
                .slice(r.from, r.to)
                .map((w) => w.word)
                .join(' ')
            ).length >= MIN_CONTENT
        )
        .map((r) => {
          const start = this.words[r.from].start;
          const end = this.words[r.to - 1].end;
          return {
            start,
            end,
            words: r.same,
            exact:
              r.same === r.to - r.from && r.same === r.theirsTo - r.theirsFrom,
            key: other.key,
            name: other.name,
            page: theirs[r.theirsFrom].page,
            quoted: this.quoted(start),
            cited: this.cited(other.key, start, end),
          };
        })
    );
  }

  /** The paragraph around it. */
  private paragraph(start: number, end = start) {
    const before = this.source.slice(0, start);
    const blank = [...before.matchAll(/\n[ \t]*\r?\n/g)].at(-1);
    const next = this.source.slice(end).search(/\n[ \t]*\r?\n/);
    return {
      start: blank ? blank.index + blank[0].length : 0,
      end: next < 0 ? this.source.length : end + next,
    };
  }

  private cited(key: string, start: number, end: number): boolean {
    if (!key) return false;
    const p = this.paragraph(start, end);
    return this.cites.some(
      (c) =>
        c.key === key.toLowerCase() && c.start >= p.start && c.start < p.end
    );
  }

  /** Whether it starts inside quotation marks or a quotation. */
  private quoted(start: number): boolean {
    const before = this.source.slice(0, start);
    const inside = /\\(begin|end)\{(?:quote|quotation|displayquote)\}/g;
    if ([...before.matchAll(inside)].at(-1)?.[1] === 'begin') return true;
    const text = before.slice(this.paragraph(start).start);
    const open = (from: string, to: string) =>
      text.lastIndexOf(from) > text.lastIndexOf(to);
    if (open('``', "''") || open('“', '”') || open('\\enquote{', '}'))
      return true;
    // Straight marks open and close alike.
    return (text.match(/(?<!\\)"/g) ?? []).length % 2 === 1;
  }
}

const join = (words: { word: string }[], at: number) => {
  let out = '';
  for (let i = at; i < at + SHINGLE; i++) out += `${words[i].word} `;
  return out;
};

/** The longest stretch for each place, in order: one place, one source. */
export function withoutRepeats(overlaps: Overlap[]): Overlap[] {
  const kept: Overlap[] = [];
  for (const o of [...overlaps].sort((a, b) => b.words - a.words))
    if (!kept.some((k) => o.start < k.end && k.start < o.end)) kept.push(o);
  return kept.sort((a, b) => a.start - b.start);
}

/** What to say about one; null when it is quoted and cited as it should be. */
export function advice(o: Overlap): string | null {
  if (o.quoted && o.cited) return null;
  const where = `${o.name}${o.page === null ? '' : ` (page ${o.page} of the file)`}`;
  const same = o.exact
    ? `These ${o.words} words are also in ${where}`
    : `This is close to a passage in ${where}: ${o.words} words are the same`;
  if (o.quoted) return `${same}. Cite it where you quote it.`;
  if (o.cited)
    return `${same}, which you cite here. Put them in quotation marks with the page, or say it in your own words.`;
  return `${same}. If they come from there, quote and cite it, or say it in your own words and cite it.`;
}
