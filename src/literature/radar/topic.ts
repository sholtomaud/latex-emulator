/**
 * What a document is about (ADR 0058): its title, abstract, headings and
 * the sentences that claim something, and searches made of their words.
 * Pure.
 */
import type { Node } from '../../latex/ast/nodes.ts';
import { analyzeDocument } from '../../latex/document/structure.ts';
import { proseRuns } from '../../latex/lint/prose.ts';
import { parse } from '../../latex/parser/parser.ts';
import { walk } from '../../render/bibliography.ts';
import { keywords, stems } from '../find.ts';

export interface Topic {
  title: string;
  authors: string[];
  abstract: string;
  headings: string[];
  claims: string[];
  /** It says it repeats an earlier study. */
  replication: boolean;
}

/** Commands whose arguments aren't words of the text. */
const SILENT =
  /^(?:(?:sub)*section|paragraph|thanks|footnote|label|(?:eq|page)?ref|nocite|cite.*)$/;

function read(nodes: Node[]): string {
  return nodes
    .map((n) => {
      switch (n.kind) {
        case 'text':
          return n.value;
        case 'group':
          return read(n.children);
        case 'environment':
          return n.mathMode ? ' ' : ` ${read(n.children)} `;
        case 'command':
          return SILENT.test(n.name)
            ? ''
            : read(
                n.args.filter((a) => !a.optional).flatMap((a) => a.children)
              );
        case 'comment':
          return '';
        default:
          return ' ';
      }
    })
    .join('');
}
const words = (nodes: Node[]) =>
  read(nodes)
    .replace(/\s+/g, ' ')
    .replace(/ (?=[.,;:!?])/g, '')
    .trim();

const WHO = /\b(?:we|our|this (?:paper|study|article|work))\b/i;
const CLAIMS =
  /\b(?:show|demonstrate|find|found|propose|argue|introduce|present|report|establish|prove|provide|contribute)(?:s|d|ed)?\b/i;
const MAX_CLAIMS = 8;

const REPLICATION =
  /^replication of\b|\b(?:an?|our|this|direct|conceptual|close|exact|preregistered|registered) replication\b|\b(?:we|paper|study) (?:replicates?|repeats?|reproduces?)\b/i;

export function topicOf(source: string): Topic {
  const { root } = parse(source);
  const { metadata, body } = analyzeDocument(root);
  let abstract = '';
  const headings: string[] = [];
  walk(body, (n) => {
    if (n.kind === 'environment' && n.name === 'abstract')
      abstract ||= words(n.children);
    if (n.kind === 'command' && /^(?:sub)*section$/.test(n.name))
      headings.push(words(n.args.find((a) => !a.optional)?.children ?? []));
  });
  const title = words(metadata.title ?? []);
  const claims = proseRuns({ ...root, children: body })
    .flatMap((run) => words(run).split(/(?<=[.!?]) (?=\p{Lu})/u))
    .filter((s) => WHO.test(s) && CLAIMS.test(s) && !abstract.includes(s))
    .slice(0, MAX_CLAIMS);
  // \and is a command: split on it before reading the names.
  const authors: Node[][] = [[]];
  for (const n of metadata.author ?? [])
    if (n.kind === 'command' && n.name === 'and') authors.push([]);
    else authors.at(-1)!.push(n);
  return {
    title,
    authors: authors.map(words).filter(Boolean),
    abstract,
    headings: headings.filter(Boolean),
    claims,
    replication: REPLICATION.test(title) || REPLICATION.test(abstract),
  };
}

const MAX_WORDS = 8;
export const shortQuery = (text: string) =>
  keywords(text).split(' ').slice(0, MAX_WORDS).join(' ');

/** Searches made without a model; none when there is nothing to go on. */
export function topicQueries(t: Topic): string[] {
  const counts = new Map<string, { word: string; n: number }>();
  for (const word of keywords(t.abstract, Infinity).toLowerCase().split(' ')) {
    const [stem] = stems(word);
    if (stem) counts.set(stem, { word, n: 0 });
  }
  for (const stem of stems(t.abstract)) {
    const c = counts.get(stem);
    if (c) c.n++;
  }
  const common = [...counts.values()]
    .sort((a, b) => b.n - a.n)
    .slice(0, MAX_WORDS)
    .map((c) => c.word)
    .join(' ');
  const queries = [shortQuery(t.title), common].filter(Boolean);
  if (queries.length || !t.claims.length) return queries;
  return [
    shortQuery(t.claims[0].replace(WHO, ' ').replace(CLAIMS, ' ')),
  ].filter(Boolean);
}
