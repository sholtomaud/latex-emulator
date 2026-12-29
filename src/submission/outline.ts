import type { CommandNode, EnvironmentNode, Node } from '../latex/ast/nodes.ts';
import { csv } from '../latex/classes/apa7.ts';
import { analyzeDocument } from '../latex/document/structure.ts';
import { parse } from '../latex/parser/parser.ts';
import type { Range } from '../latex/source.ts';
import { walk } from '../render/bibliography.ts';
import { textOf } from './text.ts';

/**
 * What a venue's rules are about (ADR 0047): the document's sections, and
 * its title, authors, abstract, keywords and highlights, wherever the class
 * puts them. Pure.
 */

const LEVELS: Record<string, number> = {
  chapter: 0,
  section: 1,
  subsection: 2,
  subsubsection: 3,
  paragraph: 4,
  subparagraph: 5,
};

/** Each heading's level, from 1: \chapter comes first where there are any. */
export function headingLevels(body: Node[]): Record<string, number> {
  const chapters = body.some(
    (n) => n.kind === 'command' && n.name === 'chapter'
  );
  return Object.fromEntries(
    Object.entries(LEVELS).map(([name, l]) => [name, chapters ? l + 1 : l])
  );
}

export interface DocSection {
  /** 1 for \section (or \chapter), down to 5 for \subparagraph. */
  level: number;
  title: string;
  /** The heading command. */
  range: Range;
  /** Everything under it, its subsections included. */
  nodes: Node[];
  /** After \appendix. */
  appendix: boolean;
}

export interface Outline {
  /** The body before the first heading. */
  before: Node[];
  sections: DocSection[];
}

const mandatory = (c: CommandNode) =>
  c.args.find((a) => !a.optional)?.children ?? [];

export function outline(source: string): Outline {
  // llncs's credits environment only makes its sections small.
  const body = analyzeDocument(parse(source).root).body.flatMap((n) =>
    n.kind === 'environment' && n.name === 'credits' ? n.children : [n]
  );
  const levels = headingLevels(body);
  const before: Node[] = [];
  const sections: DocSection[] = [];
  let open: DocSection[] = [];
  let appendix = false;
  const start = (level: number, title: string, range: Range) => {
    open = open.filter((s) => s.level < level);
    const section = { level, title, range, nodes: [], appendix };
    sections.push(section);
    open.push(section);
  };
  for (const n of body) {
    if (n.kind === 'command' && /^append(ix|ices)$/.test(n.name)) {
      appendix = true;
      open = [];
      continue;
    }
    const references =
      (n.kind === 'command' && n.name === 'bibliography') ||
      (n.kind === 'environment' && n.name === 'thebibliography');
    if (references) {
      start(1, 'References', n.range);
      continue;
    }
    if (n.kind === 'environment' && /^(acks|acknowledge?ments)$/.test(n.name)) {
      start(1, 'Acknowledgments', n.range);
      open[0].nodes.push(...n.children);
      continue;
    }
    const level = n.kind === 'command' ? levels[n.name] : undefined;
    if (!sections.length && !level) before.push(n);
    // A heading belongs to the sections it is under.
    for (const s of open)
      if (level === undefined || s.level < level) s.nodes.push(n);
    if (n.kind === 'command' && level)
      start(level, textOf(mandatory(n)).replace(/[.:]$/, ''), n.range);
  }
  return { before, sections };
}

/** Where a section's text ends. */
export const sectionEnd = (s: DocSection): number => {
  const last = s.nodes.findLast(
    (n) => n.kind !== 'space' && n.kind !== 'parbreak'
  );
  return Math.max(s.range.end, last?.range.end ?? 0);
};

export interface FrontMatter {
  title: string;
  titleRange: Range | undefined;
  authors: string[];
  /** The \author commands. */
  authorRanges: Range[];
  abstract: { text: string; range: Range } | null;
  keywords: string[] | null;
  highlights: string[] | null;
  /** elsarticle's \journal. */
  journal: string;
}

/** Marks and notes on a name that aren't part of it. */
const NOT_NAME = new Set([
  'thanks',
  'corref',
  'fnref',
  'tnoteref',
  'footnote',
  'textsuperscript',
  'inst',
  'authornote',
  'titlenote',
  'orcidID',
  'fnmsep',
]);

/** llncs writes them in the abstract. */
const isKeywords = (n: Node) => n.kind === 'command' && n.name === 'keywords';

export function frontMatter(source: string): FrontMatter {
  const { root } = parse(source);
  const out: FrontMatter = {
    title: '',
    titleRange: undefined,
    authors: [],
    authorRanges: [],
    abstract: null,
    keywords: null,
    highlights: null,
    journal: '',
  };
  const named = (nodes: Node[]) =>
    textOf(
      nodes.filter((n) => !(n.kind === 'command' && NOT_NAME.has(n.name)))
    );
  const environment = (e: EnvironmentNode) => {
    if (e.name === 'abstract')
      out.abstract ??= {
        text: textOf(e.children.filter((n) => !isKeywords(n))),
        range: e.range,
      };
    else if (e.name === 'keyword')
      out.keywords ??= split(e.children, 'sep').map(textOf).filter(Boolean);
    else if (e.name === 'IEEEkeywords')
      out.keywords ??= textOf(e.children)
        .replace(/\.$/, '')
        .split(/[,;]/)
        .map((k) => k.trim())
        .filter(Boolean);
    else if (e.name === 'highlights') out.highlights ??= items(e.children);
  };
  walk(root.children, (n) => {
    if (n.kind === 'environment') environment(n);
    else if (n.kind !== 'command') return;
    else if (n.name === 'title' && !out.titleRange) {
      out.title = named(mandatory(n));
      out.titleRange = n.range;
    } else if (n.name === 'icmltitle' && !out.titleRange) {
      out.title = named(mandatory(n));
      out.titleRange = n.range;
    } else if (n.name === 'icmlauthor') {
      out.authorRanges.push(n.range);
      out.authors.push(named(mandatory(n)));
    } else if (/^icml(affiliation|correspondingauthor)$/.test(n.name)) {
      // Part of the title page, where names are expected.
      out.authorRanges.push(n.range);
    } else if (n.name === 'abstract') {
      // apa7's.
      out.abstract ??= { text: textOf(mandatory(n)), range: n.range };
    } else if (n.name === 'authorsnames') {
      out.authorRanges.push(n.range);
      out.authors.push(...csv(mandatory(n)).map(named));
    } else if (n.name === 'author') {
      out.authorRanges.push(n.range);
      for (const author of split(mandatory(n), 'and')) {
        // The first line, up to a comma: the rest is an address.
        const name = named(split(author, '\\')[0]).split(',')[0].trim();
        if (name) out.authors.push(name);
      }
    } else if (n.name === 'keywords' || n.name === 'icmlkeywords') {
      // \and between them in llncs, commas in acmart.
      const parts = split(mandatory(n), 'and').map(textOf);
      out.keywords ??= (
        parts.length > 1 ? parts : parts[0].split(/\s*[,;]\s*/)
      ).filter(Boolean);
    } else if (n.name === 'journal') out.journal = textOf(mandatory(n));
  });
  const { before, sections } = outline(source);
  out.highlights ??= sectionItems(sections);
  out.keywords ??= keywordLine([before, ...sections.map((s) => s.nodes)]);
  return out;
}

/** The nodes between commands of this name. */
function split(nodes: Node[], command: string): Node[][] {
  const parts: Node[][] = [[]];
  for (const n of nodes)
    // \And and \AND are conferences' \and.
    if (n.kind === 'command' && n.name.toLowerCase() === command)
      parts.push([]);
    else parts.at(-1)!.push(n);
  return parts;
}

const items = (nodes: Node[]) =>
  split(nodes, 'item').slice(1).map(textOf).filter(Boolean);

function sectionItems(sections: DocSection[]): string[] | null {
  const section = sections.find((s) => /^highlights$/i.test(s.title));
  if (!section) return null;
  const list = section.nodes.find(
    (n): n is EnvironmentNode =>
      n.kind === 'environment' && /^(itemize|enumerate)$/.test(n.name)
  );
  return list ? items(list.children) : [];
}

/** "Keywords: a, b; c", as article has no command for them. */
function keywordLine(parts: Node[][]): string[] | null {
  for (const nodes of parts)
    for (const paragraph of textOf(nodes).split('\n')) {
      const line = /^key ?words?(?: and phrases)?\s*[:.—–-]\s*(.+)$/i.exec(
        paragraph
      );
      if (line)
        return line[1]
          .split(/[,;·]/)
          .map((k) => k.trim().replace(/\.$/, ''))
          .filter(Boolean);
    }
  return null;
}
