import type { Node, RootNode } from '../ast/nodes.ts';
import type { Range } from '../source.ts';
import { lookupCommand } from '../commands/registry.ts';
import { proseRuns } from '../lint/prose.ts';

/** A word of the prose and where it is. */
export interface ProseWord {
  word: string;
  range: Range;
}

const segmenter = new Intl.Segmenter('en', { granularity: 'word' });

/**
 * Whether a neighbouring node can continue the word: an accent or symbol
 * command (caf\'e, na\"ive, \ae), a group, or more text. Spaces, ties,
 * math and other commands end it.
 */
function glues(n: Node | undefined): boolean {
  if (!n) return false;
  if (n.kind === 'text' || n.kind === 'group') return true;
  if (n.kind !== 'command') return false;
  const kind = lookupCommand(n.name)?.kind;
  return kind === 'accent' || kind === 'symbol';
}

/**
 * The words to spell-check (AGENTS §8): the prose that lint reads
 * (lint/prose.ts), split with Intl.Segmenter. Left out: words with digits
 * or dots (2nd, g.c.d, example.org), acronyms in capitals, single
 * letters, and pieces of a word broken by a command (caf\'e).
 */
export function proseWords(root: RootNode, source: string): ProseWord[] {
  const out: ProseWord[] = [];
  for (const run of proseRuns(root))
    run.forEach((node, i) => {
      if (node.kind !== 'text') return;
      const text = source.slice(node.range.start, node.range.end);
      for (const s of segmenter.segment(text)) {
        if (!s.isWordLike) continue;
        const word = s.segment;
        if (word.length < 2 || /[\d.]/.test(word)) continue;
        // Acronyms (PNG, EROI): every letter a capital.
        if (word === word.toUpperCase()) continue;
        if (s.index === 0 && glues(run[i - 1])) continue;
        if (s.index + word.length === text.length && glues(run[i + 1]))
          continue;
        const start = node.range.start + s.index;
        out.push({ word, range: { start, end: start + word.length } });
      }
    });
  return out;
}
