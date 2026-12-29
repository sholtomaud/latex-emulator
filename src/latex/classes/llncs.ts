import type { CommandNode, Node } from '../ast/nodes.ts';
import type { TheoremDef } from '../theorems.ts';
import { articleGeometry, classOptions } from './article.ts';
import type { ClassLayout } from './layout.ts';

/**
 * llncs.cls (Springer's Lecture Notes in Computer Science), as data. Pure.
 * Values are from llncs.cls 2.24 (29 January 2024).
 */

const CM = 72.27 / 2.54;

/** \spnewtheorem{name}{Title}{head font}{body font}, all counted apart. */
const theorem = (
  title: string,
  head: TheoremDef['head'],
  body: TheoremDef['body'],
  counter: string | null = title.toLowerCase()
): TheoremDef => ({ title, head, body, counter, end: '.' });

const STATEMENTS = [
  'Theorem',
  'Corollary',
  'Definition',
  'Lemma',
  'Proposition',
];
const REMARKS = [
  'Case',
  'Conjecture',
  'Example',
  'Exercise',
  'Note',
  'Problem',
  'Property',
  'Question',
  'Solution',
  'Remark',
];

/** envcountsame and envcountsect change what numbers the environments. */
function theorems(options: string[]): Record<string, TheoremDef> {
  const all = [
    ...STATEMENTS.map((t) => theorem(t, 'bf', 'it')),
    ...REMARKS.map((t) => theorem(t, 'it', 'rm')),
  ].map((d): TheoremDef => ({
    ...d,
    ...(options.includes('envcountsame') ? { counter: 'theorem' } : {}),
    ...(options.includes('envcountsect') ? { within: 'section' } : {}),
  }));
  return {
    ...Object.fromEntries(all.map((d) => [String(d.title).toLowerCase(), d])),
    claim: theorem('Claim', 'it', 'rm', null),
    proof: theorem('Proof', 'it', 'rm', null),
  };
}

/** \headlineindent: between the page number and the running head. */
export const HEADLINE_INDENT = 1.166 * CM;

export function llncsLayout(
  options: string[]
): Omit<ClassLayout, 'sectionNumber' | 'natbib' | 'chapters' | 'titlepage'> {
  // \LoadClass[twoside]{article} sets \topmargin from article's own page;
  // then the text block is 12.2 by 19.3 cm, with \headsep 16pt.
  const g = articleGeometry(classOptions(options));
  const sizes = { ...g.sizes, footnotesize: g.sizes.small };
  return {
    css: 'llncs',
    geometry: {
      ...g,
      textWidth: 12.2 * CM,
      textHeight: 19.3 * CM,
      textLeft: 72.27 + 63,
      textTop: g.textTop - g.headsep + 16,
      headsep: 16,
      // \ps@empty, or \ps@headings with runningheads: no footer either way.
      folio: false,
      sizes,
      list: {
        ...g.list,
        topsep: 8,
        parsep: 0,
        itemsep: 0,
        leftmargini: 17,
      },
      footnotesep: 7.7,
    },
    numberedLevels: 2,
    runIn: new Set(['subsubsection', 'paragraph', 'subparagraph']),
    indentAfterHeading: false,
    // \fnum@figure is \figurename\thinspace\thefigure.
    captions: { figure: 'Fig.\u202f', table: 'Table\u00a0', end: '. ' },
    bibLabel: (n) => `${n}.`,
    // \@citex: "1, 3–5" for 1,3,4,5.
    citeNumbers: { between: ',\\,', dash: '--', ranges: true },
    itemizeLabels: ['–', '•', '∗', '·'],
    theorems: theorems(options),
    names: {
      refname: 'References',
      ackname: 'Acknowledgments.',
      discintname: 'Disclosure of Interests.',
      keywordname: 'Keywords:',
    },
  };
}

export interface LlncsFront {
  title: Node[];
  subtitle: Node[] | null;
  authors: Node[][];
  institutes: Node[][];
  /** What the running heads say, with runningheads. */
  runningTitle: Node[];
  runningAuthors: Node[] | null;
}

const argument = (c: CommandNode | undefined) =>
  c?.args.findLast((a) => !a.optional)?.children;

/** The title page's commands, wherever they are written. */
export function llncsFront(nodes: Node[]): LlncsFront {
  const found = new Map<string, CommandNode>();
  const visit = (list: Node[]) => {
    for (const n of list)
      if (n.kind === 'command') found.set(n.name, n);
      else if (n.kind === 'environment' && n.name === 'document')
        visit(n.children);
  };
  visit(nodes);
  const get = (name: string) => argument(found.get(name));
  const parts = (name: string) => splitAt(get(name) ?? [], 'and');
  const title = get('title') ?? [];
  return {
    title,
    subtitle: get('subtitle') ?? null,
    authors: parts('author'),
    institutes: parts('institute'),
    runningTitle: get('titlerunning') ?? title,
    runningAuthors: get('authorrunning') ?? null,
  };
}

/** The nodes between commands of this name; none for an empty list. */
export function splitAt(nodes: Node[], command: string): Node[][] {
  if (!nodes.length) return [];
  const parts: Node[][] = [[]];
  for (const n of nodes)
    if (n.kind === 'command' && n.name === command) parts.push([]);
    else parts.at(-1)!.push(n);
  return parts;
}

/**
 * Between authors: ", ", and before the last " and " for two or ", and "
 * for more (\lastand).
 */
export const authorSeparator = (i: number, count: number) =>
  i < count - 1 ? ', ' : count === 2 ? ' and ' : ', and ';
