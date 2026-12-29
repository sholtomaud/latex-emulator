import type { ArgNode, CommandNode, Node } from '../ast/nodes.ts';
import { keyText } from '../ast/to-latex.ts';
import { plainText } from '../document/structure.ts';
import type { TheoremDef } from '../theorems.ts';
import { ACM_JOURNALS } from './acm-journals.ts';
import { articleGeometry, risen } from './article.ts';
import type { ArticleGeometry, FontSize } from './article.ts';
import type { ClassLayout } from './layout.ts';

/**
 * acmart.cls (ACM's journals and conferences), as data. Pure. Values are
 * from acmart.cls 2.03 (4 February 2024) and the amsart.cls it loads;
 * lengths geometry.sty works out are as pdflatex prints them.
 */

export type AcmFormat = 'manuscript' | 'acmsmall' | 'sigconf';

/** Each format's nearest, of the three the emulator lays out. */
const FORMATS: Record<string, AcmFormat> = {
  manuscript: 'manuscript',
  acmsmall: 'acmsmall',
  acmlarge: 'acmsmall',
  acmcp: 'acmsmall',
  sigconf: 'sigconf',
  acmtog: 'sigconf',
  siggraph: 'sigconf',
  sigplan: 'sigconf',
  sigchi: 'sigconf',
  'sigchi-a': 'sigconf',
  acmengage: 'sigconf',
};
/** What the class itself sets as sigconf. */
const RETIRED = ['siggraph', 'sigchi'];

type MainSize = 8 | 9 | 10 | 11 | 12;

/** \@typesizes: \Tiny to \Huge, one after the other, in amsart.cls. */
const LADDER: Record<MainSize, [number, number][]> = {
  8: [
    [5, 6],
    [5, 6],
    [6, 7],
    [7, 8],
    [8, 10],
    [9, 11],
    [10, 12],
    [10.95, 13],
    [12, 14],
    [14.4, 17],
  ],
  9: [
    [5, 6],
    [6, 7],
    [7, 8],
    [8, 10],
    [9, 11],
    [10, 12],
    [10.95, 13],
    [12, 14],
    [14.4, 17],
    [17.28, 20],
  ],
  10: [
    [6, 7],
    [7, 8],
    [8, 10],
    [9, 11],
    [10, 12],
    [10.95, 13],
    [12, 14],
    [14.4, 17],
    [17.28, 20],
    [20.74, 24],
  ],
  11: [
    [7, 8],
    [8, 10],
    [9, 11],
    [10, 12],
    [10.95, 13],
    [12, 14],
    [14.4, 17],
    [17.28, 20],
    [20.74, 24],
    [24.88, 30],
  ],
  12: [
    [8, 10],
    [9, 11],
    [10, 12],
    [10.95, 13],
    [12, 14],
    [14.4, 17],
    [17.28, 20],
    [20.74, 24],
    [24.88, 30],
    [24.88, 30],
  ],
};

/** Page, text block and \headheight + \headsep's text (\geometry). */
const PAGES: Record<
  AcmFormat,
  {
    paper: [number, number];
    text: [number, number];
    left: number;
    top: number;
    footskip: number;
    size: MainSize;
  }
> = {
  manuscript: {
    paper: [614.295, 794.97],
    text: [430.00462, 560],
    left: 72.27 + 1.44614,
    top: 72.27 - 3.87262 + 27,
    footskip: 12,
    size: 9,
  },
  acmsmall: {
    paper: [487.8225, 722.7],
    text: [395.8225, 574],
    left: 46,
    top: 85,
    footskip: 24,
    size: 10,
  },
  sigconf: {
    paper: [614.295, 794.97],
    text: [506.295, 626],
    left: 54,
    top: 84,
    footskip: 12,
    size: 9,
  },
};

const FLAGS = [
  'review',
  'screen',
  'anonymous',
  'nonacm',
  'authorversion',
  'authordraft',
  'timestamp',
] as const;

export interface AcmOptions {
  format: AcmFormat;
  size: MainSize;
  flags: Set<(typeof FLAGS)[number]>;
  /** What the emulator doesn't lay out as the class does. */
  other: string[];
}

export function acmOptions(options: string[]): AcmOptions {
  let format = 'manuscript';
  let size: MainSize | undefined;
  const flags = new Set<(typeof FLAGS)[number]>();
  for (const option of options) {
    const [key, value = 'true'] = option.split('=').map((s) => s.trim());
    if (key === 'format' && value in FORMATS) format = value;
    else if (key in FORMATS) format = key;
    else if (/^(8|9|10|11|12)pt$/.test(key))
      size = Number.parseInt(key) as MainSize;
    const flag = FLAGS.find((f) => f === key);
    if (flag && value === 'true') flags.add(flag);
    else if (flag) flags.delete(flag);
  }
  const nearest = FORMATS[format];
  return {
    format: nearest,
    size: size ?? PAGES[nearest].size,
    flags,
    other: [
      ...(nearest === format || RETIRED.includes(format) ? [] : [format]),
      ...['review', 'screen', 'authordraft', 'timestamp'].filter((f) =>
        flags.has(f as (typeof FLAGS)[number])
      ),
    ],
  };
}

/** \newtheoremstyle{acmplain} and {acmdefinition}. */
const theorem = (title: string, definition = false): TheoremDef => ({
  title,
  counter: 'theorem',
  within: 'section',
  head: definition ? 'it' : 'sc',
  body: definition ? 'rm' : 'it',
  end: '.',
});

const THEOREMS: Record<string, TheoremDef> = {
  theorem: theorem('Theorem'),
  conjecture: theorem('Conjecture'),
  proposition: theorem('Proposition'),
  lemma: theorem('Lemma'),
  corollary: theorem('Corollary'),
  example: theorem('Example', true),
  definition: theorem('Definition', true),
};

const PROOF: TheoremDef = {
  title: 'Proof',
  counter: null,
  head: 'sc',
  body: 'rm',
  end: '.',
  noteIsTitle: true,
  skip: 'proof',
  qed: true,
};

export function acmLayout(
  options: string[]
): Partial<ClassLayout> & Pick<ClassLayout, 'geometry' | 'css'> {
  const { format, size, other } = acmOptions(options);
  const page = PAGES[format];
  // setspace.sty \onehalfspacing, in a manuscript.
  const stretch =
    format === 'manuscript'
      ? size === 11
        ? 1.213
        : size === 12
          ? 1.241
          : 1.25
      : 1;
  const s = LADDER[size].map(([fontSize, line]): FontSize => ({
    fontSize,
    baselineskip: line * stretch,
  }));
  const sizes: ArticleGeometry['sizes'] = {
    tiny: s[0],
    scriptsize: s[1],
    footnotesize: s[2],
    small: s[3],
    normalsize: s[4],
    large: s[5],
    Large: s[6],
    LARGE: s[7],
    huge: s[8],
    Huge: s[9],
  };
  const { fontSize, baselineskip } = sizes.normalsize;
  const conference = format === 'sigconf';
  // \smallskipamount is .175\baselineskip in amsart.
  const smallskip = 0.175 * baselineskip;
  return {
    css: `acm ${conference ? 'conference' : 'journal'}${format === 'manuscript' ? ' manuscript' : ''}`,
    geometry: {
      ...articleGeometry({ size: 10, paper: 'letterpaper' }),
      paperWidth: page.paper[0],
      paperHeight: page.paper[1],
      textWidth: page.text[0],
      textHeight: page.text[1],
      textLeft: page.left,
      textTop: page.top + risen(fontSize, baselineskip),
      ...(conference ? { columnSep: 24 } : {}),
      topskip: 10,
      // \headsep, and the depth of fancyhdr's strut.
      headsep:
        14 +
        0.3 *
          sizes[format === 'manuscript' ? 'normalsize' : 'footnotesize']
            .baselineskip,
      footskip: page.footskip,
      folio: false,
      fontSize,
      baselineskip,
      parindent: 10,
      em: fontSize,
      sizes,
      list: {
        topsep: smallskip,
        partopsep: 0,
        parsep: 0,
        itemsep: 0,
        labelsep: 4,
        leftmargini: 24.5,
      },
      footnotesep: 0.6 * sizes.footnotesize.baselineskip,
      family: 'Libertine',
    },
    natbib: ['numbers', 'sort&compress'],
    numberedLevels: 3,
    runIn: new Set(['subsubsection', 'paragraph', 'subparagraph']),
    // \@adddotafter
    runInEnd: '.',
    captions: {
      figure: conference ? 'Figure\u00a0' : 'Fig.\u00a0',
      table: 'Table\u00a0',
      end: conference ? ': ' : '. ',
    },
    itemizeLabels: ['•', '–', '∗', '·'],
    // \labelenumi and the rest, in amsart.cls.
    enumerateLabel: (depth, n) =>
      `(${[String(n), letter(n), roman(n), letter(n).toUpperCase()][depth - 1]})`,
    theorems: { ...THEOREMS, proof: PROOF },
    theoremStyle: { head: 'sc', body: 'it', end: '.' },
    ...(other.length ? { otherOptions: other } : {}),
  };
}

const letter = (n: number) => String.fromCharCode(96 + n);
const roman = (n: number) =>
  ['i', 'ii', 'iii', 'iv', 'v', 'vi', 'vii', 'viii', 'ix', 'x'][n - 1] ??
  String(n);

/* ---------------------------------------------------------- the title page */

export interface Affiliation {
  position: Node[];
  department: Node[];
  institution: Node[];
  city: Node[];
  state: Node[];
  country: Node[];
}

export interface AcmAuthor {
  name: Node[];
  /** What the running heads call them, \author[short]{…}. */
  short: Node[] | null;
  /** \email and \affiliation in the order they are written. */
  after: (
    | { kind: 'email'; children: Node[] }
    | { kind: 'affiliation'; of: Affiliation }
  )[];
  /** The text of each \authornote; its mark's number for \authornotemark. */
  notes: (Node[] | number)[];
}

export interface AcmFront {
  title: Node[];
  /** \title[short]{…} */
  shortTitle: Node[];
  subtitle: Node[] | null;
  titleNotes: Node[][];
  authors: AcmAuthor[];
  /** \renewcommand{\shortauthors}{…} */
  shortAuthors: Node[] | null;
  /** \authorsaddresses, when the document gives its own. */
  addresses: Node[] | null;
  thanks: Node[][];
  abstract: Node[] | null;
  teasers: Node[][];
  concepts: Concept[];
  keywords: Node[];
  received: { what: string; when: Node[] }[];
  /** \acmVolume and so on, by name; without a default when it isn't given. */
  values: Record<string, string>;
  conference: {
    short: string;
    name: string;
    date: string;
    venue: string;
  } | null;
  /** \settopmatter's */
  topmatter: Record<string, string>;
}

/** \ccsdesc{General~Specific}, by the general concept. */
export interface Concept {
  general: string;
  specific: { name: string; weight: number }[];
}

const args = (c: CommandNode) =>
  c.args.filter((a: ArgNode) => !a.optional).map((a) => a.children);
const first = (c: CommandNode): Node[] => args(c)[0] ?? [];
const optional = (c: CommandNode): Node[] | null =>
  c.args.find((a) => a.optional)?.children ?? null;
const blank = (nodes: Node[]) =>
  nodes.every((n) => n.kind === 'space' || n.kind === 'comment');
/** One line of text. */
export const lineText = (nodes: Node[]): string =>
  nodes
    .map((n) => (n.kind === 'special' && n.char === '~' ? ' ' : plainText([n])))
    .join('')
    .replace(/\s+/g, ' ')
    .trim();

const VALUES = [
  'acmVolume',
  'acmNumber',
  'acmArticle',
  'acmYear',
  'acmMonth',
  'acmDOI',
  'acmISBN',
  'acmBooktitle',
  'acmJournal',
  'acmSubmissionID',
  'setcopyright',
  'copyrightyear',
];

function affiliation(nodes: Node[]): Affiliation {
  const of: Affiliation = {
    position: [],
    department: [],
    institution: [],
    city: [],
    state: [],
    country: [],
  };
  for (const n of nodes)
    if (n.kind === 'command' && n.name in of)
      of[n.name as keyof Affiliation] = first(n);
  return of;
}

/** Text without \titlenote, \thanks and the like, which go elsewhere. */
function takeNotes(nodes: Node[], names: string[]) {
  const notes: Node[][] = [];
  const rest = nodes.filter((n) => {
    if (n.kind !== 'command' || !names.includes(n.name)) return true;
    notes.push(first(n));
    return false;
  });
  return { rest, notes };
}

/** acmart's title page, whose parts come before \maketitle, in any order. */
export function acmFront(nodes: Node[]): AcmFront {
  const front: AcmFront = {
    title: [],
    shortTitle: [],
    subtitle: null,
    titleNotes: [],
    authors: [],
    shortAuthors: null,
    addresses: null,
    thanks: [],
    abstract: null,
    teasers: [],
    concepts: [],
    keywords: [],
    received: [],
    values: {},
    conference: null,
    topmatter: {},
  };
  const command = (c: CommandNode) => {
    const author = front.authors.at(-1);
    switch (c.name) {
      case 'title': {
        const { rest, notes } = takeNotes(first(c), ['titlenote', 'thanks']);
        front.title = rest;
        front.shortTitle = optional(c) ?? rest;
        front.titleNotes.push(...notes);
        break;
      }
      case 'subtitle': {
        const { rest, notes } = takeNotes(first(c), ['subtitlenote']);
        front.subtitle = blank(rest) ? null : rest;
        front.titleNotes.push(...notes);
        break;
      }
      case 'titlenote':
      case 'subtitlenote':
        front.titleNotes.push(first(c));
        break;
      case 'author':
        front.authors.push({
          name: first(c),
          short: optional(c),
          after: [],
          notes: [],
        });
        break;
      case 'email':
        author?.after.push({ kind: 'email', children: first(c) });
        break;
      case 'affiliation':
        author?.after.push({ kind: 'affiliation', of: affiliation(first(c)) });
        break;
      case 'authornote':
        author?.notes.push(first(c));
        break;
      case 'authornotemark':
        author?.notes.push(Number(plainText(optional(c) ?? [])) || 1);
        break;
      case 'authorsaddresses':
        front.addresses = first(c);
        break;
      case 'renewcommand':
        if (
          c.args.some((a) =>
            a.children.some(
              (n) => n.kind === 'command' && n.name === 'shortauthors'
            )
          )
        )
          front.shortAuthors = args(c).at(-1)!;
        break;
      case 'thanks':
        front.thanks.push(first(c));
        break;
      case 'ccsdesc': {
        const [general, specific] = splitTie(first(c));
        let of = front.concepts.find((x) => x.general === general);
        if (!of) front.concepts.push((of = { general, specific: [] }));
        if (specific)
          of.specific.push({
            name: specific,
            weight: Number(plainText(optional(c) ?? [])) || 100,
          });
        break;
      }
      case 'keywords':
        front.keywords = first(c);
        break;
      case 'received':
        front.received.push({
          what:
            plainText(optional(c) ?? []) ||
            (front.received.length ? 'revised' : 'Received'),
          when: first(c),
        });
        break;
      case 'acmConference': {
        const [name, date, venue] = args(c).map(lineText);
        const short = lineText(optional(c) ?? []) || name;
        front.conference = { short, name, date, venue };
        break;
      }
      case 'settopmatter':
        for (const part of plainText(first(c)).split(',')) {
          const [key, value = 'true'] = part.split('=').map((x) => x.trim());
          if (key) front.topmatter[key] = value;
        }
        break;
      default:
        if (VALUES.includes(c.name))
          front.values[c.name] = (
            c.name === 'acmDOI' ? keyText(first(c)) : lineText(first(c))
          ).trim();
    }
  };
  const visit = (list: Node[]) => {
    for (const n of list)
      if (n.kind === 'command') command(n);
      else if (n.kind === 'environment') {
        if (n.name === 'document') visit(n.children);
        else if (n.name === 'abstract' && !blank(n.children))
          front.abstract = n.children;
        else if (n.name === 'teaserfigure') front.teasers.push(n.children);
      }
  };
  visit(nodes);
  return front;
}

/** \ccsdesc@parse: what is before the first tie, and what is after it. */
function splitTie(nodes: Node[]): [string, string] {
  const at = nodes.findIndex((n) => n.kind === 'special' && n.char === '~');
  return at === -1
    ? [lineText(nodes), '']
    : [lineText(nodes.slice(0, at)), lineText(nodes.slice(at + 1))];
}

/** Authors who share the affiliation after the last of them. */
export function authorGroups(authors: AcmAuthor[]): AcmAuthor[][] {
  const groups: AcmAuthor[][] = [];
  let open = false;
  for (const a of authors) {
    if (open) groups.at(-1)!.push(a);
    else groups.push([a]);
    open = !a.after.some((x) => x.kind === 'affiliation');
  }
  return groups;
}

/** amsart.cls \andify: "A", "A and B", "A, B, and C". */
export const andify = (i: number, count: number): string =>
  i === 0 ? '' : i < count - 1 ? ', ' : count === 2 ? ' and ' : ', and ';

const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

/** Where and when a paper appears, with the class's defaults. */
export function acmIssue(front: AcmFront, format: AcmFormat, today: Date) {
  const v = front.values;
  const month = Number(v.acmMonth) || today.getMonth() + 1;
  const year = v.acmYear ?? String(today.getFullYear());
  const [journal, issn] = ACM_JOURNALS[v.acmJournal] ?? ['', 'XXXX-XXXX'];
  const conference =
    front.conference ??
    (format === 'sigconf'
      ? {
          short: 'Conference’17',
          name: 'ACM Conference',
          date: 'July 2017',
          venue: 'Washington, DC, USA',
        }
      : null);
  return {
    journal,
    issn,
    year,
    month,
    date: `${MONTHS[month - 1]} ${year}`,
    volume: v.acmVolume ?? '1',
    number: v.acmNumber ?? '1',
    article: v.acmArticle ?? '',
    doi: v.acmDOI ?? '10.1145/nnnnnnn.nnnnnnn',
    isbn: v.acmISBN ?? '978-x-xxxx-xxxx-x/YY/MM',
    conference,
    booktitle:
      v.acmBooktitle ||
      (conference
        ? `Proceedings of ${conference.name}${conference.short === conference.name ? '' : ` (${conference.short})`}`
        : ''),
    copyright: v.setcopyright ?? 'acmlicensed',
    copyrightYear: v.copyrightyear ?? year,
  };
}

export type AcmIssue = ReturnType<typeof acmIssue>;

/** \@copyrightpermission, for what a paper's authors usually choose. */
export function permission(copyright: string): string {
  const copies = (what: string) =>
    `Permission to make digital or hard copies of ${what} of this work for personal or classroom use is granted without fee provided that copies are not made or distributed for profit or commercial advantage and that copies bear this notice and the full citation on the first page.`;
  const others = (whom: string) =>
    `${copies('all or part')} Copyrights for components of this work owned by others than ${whom} must be honored. Abstracting with credit is permitted. To copy otherwise, or republish, to post on servers or to redistribute to lists, requires prior specific permission and/or a fee. Request permissions from permissions@acm.org.`;
  switch (copyright) {
    case 'acmcopyright':
      return others('ACM');
    case 'acmlicensed':
      return others('the author(s)');
    case 'rightsretained':
      return `${copies('part or all')} Copyrights for third-party components of this work must be honored. For all other uses, contact the owner/author(s).`;
    case 'cc':
      return 'This work is licensed under a Creative Commons Attribution 4.0 International License.';
    default:
      return '';
  }
}

/** \@copyrightowner, after © and the year; '' where nobody has it. */
export function copyrightOwner(copyright: string): string {
  if (copyright === 'none' || copyright === 'usgov') return '';
  if (copyright === 'acmcopyright') return 'ACM.';
  if (copyright === 'cagov') return 'Copyright Crown in Right of Canada.';
  const held = 'Copyright held by the owner/author(s).';
  return /^(acmlicensed|licensedusgovmixed|licensedcagovmixed|licensedothergov)$/.test(
    copyright
  )
    ? `${held} Publication rights licensed to ACM.`
    : held;
}
