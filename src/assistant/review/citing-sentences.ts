/**
 * The claims to check (ADR 0039): every citation in the body, with the
 * sentence that makes the claim. Pure.
 */
import { parse } from '../../latex/parser/parser.ts';
import { CITE_COMMANDS } from '../../latex/commands/registry.ts';
import { citeKeyRanges } from '../../references/cite-check.ts';
import { walk } from '../../render/bibliography.ts';

export interface Citation {
  key: string;
  keyStart: number;
  keyEnd: number;
  /** The citing sentence, exactly as in the source. */
  start: number;
  end: number;
  text: string;
}

/** Where a sentence can't go on: paragraphs, headings, items, environments. */
const BREAK =
  /\n[ \t]*\r?\n|\\(?:begin|end)\{[^}]*\}(?:\[[^\]]*\])?|\\(?:sub)*section\*?\{[^}]*\}|\\(?:item|par|maketitle|newpage|clearpage)\b(?:\[[^\]]*\])?|\\caption(?:\[[^\]]*\])?\{/g;

/** Words whose full stop doesn't end a sentence; single letters too. */
const ABBREVIATION =
  /(?:^|[^\p{L}])(?:\p{L}|e\.g|i\.e|cf|al|figs?|eqs?|secs?|ch|vs|dr|prof|no|vol|pp|approx|resp|st|ca)$/iu;

/** Stands for a citation, one per character, so offsets stay. */
const CITE = '\uE000';
const AFTER_CITES = /^\s*\uE000[\s\uE000]*(?=\p{Lu}|\.|$)/u;

const blank = (s: string) => s.replace(/[^\n]/g, ' ');

/** The source with comments blanked and citations made one word, same offsets. */
function masked(source: string): { text: string; cites: Set<number> } {
  let text = source.replace(
    /(^|[^\\])(%.*)$/gm,
    (_, before: string, comment: string) => before + blank(comment)
  );
  const cites = new Set<number>();
  walk(parse(source).root.children, (n) => {
    if (n.kind !== 'command' || !CITE_COMMANDS.has(n.name)) return;
    const { start } = n.range;
    const end = Math.max(n.range.end, ...n.args.map((a) => a.range.end));
    for (let i = start; i < end; i++) cites.add(i);
    text = `${text.slice(0, start)}${CITE.repeat(end - start)}${text.slice(end)}`;
  });
  return { text, cites };
}

/** Offsets in a block where a sentence ends (after its full stop). */
function sentenceEnds(block: string): number[] {
  const out: number[] = [];
  for (const m of block.matchAll(/[.!?]+['’”)\]}]*(?=\s+(\S))/g)) {
    if (/\p{Ll}/u.test(m[1])) continue;
    if (m[0][0] === '.' && ABBREVIATION.test(block.slice(0, m.index))) continue;
    const end = m.index + m[0].length;
    // "Claim. \cite{x} More": the citation belongs to the claim before it;
    // in "Claim. \citet{x} showed" it opens the next sentence.
    const cites = AFTER_CITES.exec(block.slice(end));
    out.push(cites ? end + cites[0].length : end);
  }
  return out;
}

export function citations(source: string): Citation[] {
  const begin = source.indexOf('\\begin{document}');
  const from = begin >= 0 ? begin + '\\begin{document}'.length : 0;
  const stop = source.indexOf('\\end{document}', from);
  const to = stop >= 0 ? stop : source.length;
  const { text, cites } = masked(source);
  const breaks = [...text.matchAll(BREAK)].map((m) => ({
    start: m.index,
    end: m.index + m[0].length,
  }));
  return citeKeyRanges(source)
    .filter((k) => k.start >= from && k.end <= to && cites.has(k.start))
    .map((k) => {
      const a = Math.max(
        from,
        ...breaks.filter((b) => b.end <= k.start).map((b) => b.end)
      );
      const z = Math.min(
        to,
        ...breaks.filter((b) => b.start >= k.end).map((b) => b.start)
      );
      const ends = sentenceEnds(text.slice(a, z)).map((e) => a + e);
      let start = Math.max(a, ...ends.filter((e) => e <= k.start));
      let end = Math.min(z, ...ends.filter((e) => e >= k.end));
      start += /^\s*/.exec(text.slice(start, end))![0].length;
      end -= /\s*$/.exec(text.slice(start, end))![0].length;
      return {
        key: k.key,
        keyStart: k.start,
        keyEnd: k.end,
        start,
        end,
        text: source.slice(start, end),
      };
    });
}

/** The claim in plain words: no comments, citations, maths or markup. */
export const claimText = (text: string) =>
  masked(text)
    .text.replace(/\uE000+/g, ' ')
    .replace(/\$[^$]*\$/g, ' ')
    .replace(/\\([%&$#_])/g, '$1')
    .replace(/\\[a-zA-Z@]+\*?/g, ' ')
    .replace(/[{}~]/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/ (?=[.,;:!?])/g, '')
    .trim();
