/**
 * The AI-use record in words (ADR 0040): a summary for the panel and the
 * disclosure statement journals ask for. Pure.
 */
import { PROVIDERS } from '../assistant/providers.ts';
import { escapeText } from '../convert/escape.ts';
import type { TextEdit } from '../changes/changes.ts';
import { parse } from '../latex/parser/parser.ts';
import { proseRuns } from '../latex/lint/prose.ts';
import { remaining } from './provenance.ts';
import type { AiBlock, AiSource, Via } from './provenance.ts';

/**
 * Elsevier's title for the section, and its wording below (its generative
 * AI policy for journals, read December 2026). Other publishers ask for the
 * same facts in the acknowledgements or methods, in no fixed words.
 */
export const DECLARATION =
  'Declaration of generative AI and AI-assisted technologies in the manuscript preparation process';

export function sourceName(by: AiSource | null): string {
  if (!by) return 'a model that was not recorded';
  if (by.provider === 'agent')
    return by.model ? `the AI agent ${by.model}` : 'an AI agent';
  if (by.provider === 'local') {
    // llama.cpp names a model by its file: leave the folders out.
    const file = by.model.replace(/^.*[\\/]/, '').replace(/\.gguf$/i, '');
    return `${file ? `${file}, ` : ''}a model run on the author’s own computer`;
  }
  const { name } = PROVIDERS[by.provider];
  if (by.model === 'openrouter/auto') return `${name}, a model it chose`;
  return by.model ? `${name}, ${by.model}` : name;
}

const WORD = /[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*/gu;
const countWords = (s: string) =>
  s.replace(/\\[a-zA-Z]+/g, ' ').match(WORD)?.length ?? 0;
export const wordCount = (n: number) => `${n} ${n === 1 ? 'word' : 'words'}`;

export interface AiUseSummary {
  /** Words of prose in the document. */
  words: number;
  /** Those that are mostly as a model wrote them. */
  aiWords: number;
  /** Their share: "12%", "less than 1%". */
  percent: string;
}

export function summarise(source: string, blocks: AiBlock[]): AiUseSummary {
  const spans = blocks.flatMap((b) => b.spans);
  let words = 0;
  let aiWords = 0;
  for (const run of proseRuns(parse(source).root))
    for (const n of run) {
      if (n.kind !== 'text') continue;
      const text = source.slice(n.range.start, n.range.end);
      for (const m of text.matchAll(WORD)) {
        words++;
        const start = n.range.start + m.index;
        const end = start + m[0].length;
        const theirs = spans.reduce(
          (sum, s) =>
            sum + Math.max(0, Math.min(end, s.end) - Math.max(start, s.start)),
          0
        );
        if (theirs * 2 > end - start) aiWords++;
      }
    }
  return { words, aiWords, percent: percentOf(aiWords, words) };
}

function percentOf(part: number, whole: number): string {
  if (!part) return '0%';
  const p = (100 * part) / whole;
  return p < 1 ? 'less than 1%' : `${Math.round(p)}%`;
}

const about = (percent: string) =>
  percent.startsWith('less') ? 'Less than 1%' : `About ${percent}`;

/** The panel's one line. */
export function summaryLine(source: string, blocks: AiBlock[]): string {
  if (!blocks.length) return 'No text from the assistant in this document.';
  const n = `${blocks.length} ${blocks.length === 1 ? 'block' : 'blocks'} from the assistant.`;
  const { aiWords, percent } = summarise(source, blocks);
  return aiWords
    ? `${n} ${about(percent)} of the words are still as it wrote them.`
    : `${n} None of that text is left.`;
}

const CAME: Record<Via, string> = {
  insert: 'Inserted from the chat',
  edit: 'An edit applied from the chat',
  suggestion: 'Accepted while typing',
  copied: 'Copied from the chat',
};

/** How a block came in, and how much of it is left in `source`. */
export function blockLine(b: AiBlock, source: string): string {
  const share = remaining(b, source);
  const came =
    b.by?.provider === 'agent' ? 'An edit an agent made' : CAME[b.via];
  if (share === null) return `${came}; added no words`;
  const left =
    share === 1
      ? 'all still there'
      : share === 0
        ? 'none left'
        : `${Math.min(99, Math.max(1, Math.round(share * 100)))}% still there`;
  return `${came}; ${wordCount(countWords(b.text))}, ${left}`;
}

const list = (items: string[], and: string, comma = ', ') =>
  items.length < 2
    ? items.join('')
    : `${items.slice(0, -1).join(comma)}${and}${items.at(-1)}`;

/** The statement, for the author to check and edit; '' with nothing to say. */
export function disclosure(source: string, blocks: AiBlock[]): string {
  if (!blocks.length) return '';
  const tools = [...new Set(blocks.map((b) => sourceName(b.by)))];
  const has = (...vias: Via[]) => blocks.some((b) => vias.includes(b.via));
  const why = [
    ...(has('insert', 'copied') ? ['draft passages'] : []),
    ...(has('edit') ? ['revise wording'] : []),
    ...(has('suggestion') ? ['suggest words while writing'] : []),
  ];
  const these = tools.length > 1 ? 'these tools' : 'this tool';
  const { aiWords, percent } = summarise(source, blocks);
  const share = aiWords
    ? `${about(percent)} of the words of the article are as ${these} wrote them.`
    : `None of the text ${these} wrote remains in the article.`;
  return `During the preparation of this work, the author(s) used ${list(tools, '; and ', '; ')} in order to ${list(why, ' and ')}. ${share} After using ${these}, the author(s) reviewed and edited the content as needed and take(s) full responsibility for the content of the published article.`;
}

/**
 * The edit that puts the statement in the document: over the one already
 * there, else before the references, else at the end.
 */
export function placeStatement(source: string, statement: string): TextEdit {
  const section = `\\section*{${DECLARATION}}\n${escapeText(statement.trim())}\n`;
  const old = /^[ \t]*\\section\*?\{Declaration of generative AI[^}]*\}/m.exec(
    source
  );
  const from = old ? old.index + old[0].length : 0;
  const next = (
    old
      ? /^[ \t]*\\(?:(?:sub)*section|appendix|bibliography(?:style)?|begin\{thebibliography\}|end\{document\})/m
      : /^[ \t]*\\(?:bibliography(?:style)?\b|begin\{thebibliography\}|end\{document\})/m
  ).exec(source.slice(from));
  const end = next ? from + next.index : source.length;
  const start = old ? old.index : end;
  const before = source.slice(0, start);
  const gap =
    !before || before.endsWith('\n\n')
      ? ''
      : before.endsWith('\n')
        ? '\n'
        : '\n\n';
  return { start, end, text: `${gap}${section}${next ? '\n' : ''}` };
}
