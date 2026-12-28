/**
 * Finding passages of the author's own papers again (ADR 0057): by their
 * words (BM25), and by meaning when there are embeddings, the two joined
 * by reciprocal rank fusion. Pure.
 */
import { stems } from '../find.ts';
import type { Passage } from './passages.ts';

export interface IndexedPaper {
  /** Its citation key. */
  key: string;
  title: string;
  authors: string;
  year: string;
  /** What was there to index. */
  basis: 'text' | 'abstract';
  /** What the library's entry was, to notice another under the same key. */
  source: string;
  passages: Passage[];
  /** Unit vectors, one for each passage, and what made them. */
  vectors?: Float32Array[];
  model?: string;
}

export interface Recalled extends Passage {
  key: string;
  title: string;
  authors: string;
  year: string;
  basis: IndexedPaper['basis'];
}

export interface RecallOptions {
  /** The query's own vector, from the same model. */
  vector?: Float32Array;
  model?: string;
  limit?: number;
}

/** BM25's usual constants. */
const K1 = 1.2;
const B = 0.75;
/** Reciprocal rank fusion's. */
const K = 60;
/** Cosines below this are no resemblance at all. */
const LEAST_ALIKE = 0.3;
const PER_PAPER = 2;
/** Of each ranking, what is worth joining. */
const DEPTH = 50;

const dot = (a: Float32Array, b: Float32Array) =>
  a.reduce((sum, x, i) => sum + x * b[i], 0);

/** Stems of a passage, kept while the paper's record is. */
const wordsOf = new WeakMap<Passage, Map<string, number>>();
function counts(p: Passage): Map<string, number> {
  let n = wordsOf.get(p);
  if (!n) {
    n = new Map();
    for (const w of stems(p.text)) n.set(w, (n.get(w) ?? 0) + 1);
    wordsOf.set(p, n);
  }
  return n;
}

export function recall(
  papers: IndexedPaper[],
  query: string,
  { vector, model, limit = 8 }: RecallOptions = {}
): Recalled[] {
  const all = papers.flatMap((paper) =>
    paper.passages.map((passage, i) => ({
      paper,
      passage,
      vector: paper.model === model ? paper.vectors?.[i] : undefined,
      words: counts(passage),
      score: 0,
    }))
  );
  const lengthOf = (words: Map<string, number>) =>
    [...words.values()].reduce((a, b) => a + b, 0);
  const average =
    all.reduce((n, d) => n + lengthOf(d.words), 0) / Math.max(1, all.length);
  const wanted = [...new Set(stems(query))].map((word) => {
    const having = all.filter((d) => d.words.has(word)).length;
    return {
      word,
      weight: Math.log(1 + (all.length - having + 0.5) / (having + 0.5)),
    };
  });
  const join = (value: (d: (typeof all)[number]) => number, least: number) =>
    all
      .map((d) => ({ d, v: value(d) }))
      .filter(({ v }) => v > least)
      .sort((a, b) => b.v - a.v)
      .slice(0, DEPTH)
      .forEach(({ d }, i) => (d.score += 1 / (K + i)));
  join((d) => {
    const length = lengthOf(d.words);
    return wanted.reduce((sum, { word, weight }) => {
      const n = d.words.get(word) ?? 0;
      return (
        sum +
        (weight * n * (K1 + 1)) / (n + K1 * (1 - B + (B * length) / average))
      );
    }, 0);
  }, 0);
  if (vector)
    join(
      (d) => (d.vector?.length === vector.length ? dot(d.vector, vector) : 0),
      LEAST_ALIKE
    );

  const taken = new Map<string, number>();
  return all
    .filter((d) => d.score > 0)
    .sort((a, b) => b.score - a.score)
    .filter(({ paper: { key } }) => {
      const n = (taken.get(key) ?? 0) + 1;
      taken.set(key, n);
      return n <= PER_PAPER;
    })
    .slice(0, limit)
    .map(({ paper: { key, title, authors, year, basis }, passage }) => ({
      key,
      title,
      authors,
      year,
      basis,
      ...passage,
    }));
}
