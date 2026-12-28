import type { ArgNode, CommandNode, Node } from '../ast/nodes.ts';
import { articleGeometry, classOptions } from './article.ts';
import type { ArticleGeometry, FontSize } from './article.ts';
import type { ClassLayout } from './layout.ts';
import { Alph, Roman, alph } from './numerals.ts';

/**
 * revtex4-2.cls (the American Physical Society's journals), as data. Pure.
 * Values are from REVTeX 4.2f: revtex4-2.cls, aps4-2.rtx, and aps10pt4-2.rtx,
 * aps11pt4-2.rtx and aps12pt4-2.rtx for each size.
 */

const f = (fontSize: number, baselineskip: number): FontSize => ({
  fontSize,
  baselineskip,
});

type Sizes = ArticleGeometry['sizes'];

const SIZES: Record<10 | 11 | 12, Sizes> = {
  10: {
    tiny: f(5, 6),
    scriptsize: f(7, 8),
    footnotesize: f(8, 9.5),
    small: f(9, 10.5),
    normalsize: f(10, 11.5),
    large: f(12, 14),
    Large: f(14.4, 18),
    LARGE: f(17.28, 22),
    huge: f(20.74, 25),
    Huge: f(24.88, 30),
  },
  11: {
    tiny: f(6, 7),
    scriptsize: f(8, 9.5),
    footnotesize: f(9, 11),
    small: f(10, 12),
    normalsize: f(10.95, 13.6),
    large: f(12, 14),
    Large: f(14.4, 18),
    LARGE: f(17.28, 22),
    huge: f(20.74, 25),
    Huge: f(24.88, 30),
  },
  12: {
    tiny: f(6, 7),
    scriptsize: f(8, 9.5),
    footnotesize: f(10, 14.5),
    small: f(10.95, 14.5),
    normalsize: f(12, 14),
    large: f(14.4, 18),
    Large: f(17.28, 22),
    LARGE: f(20.74, 25),
    huge: f(24.88, 30),
    Huge: f(24.88, 30),
  },
};

/** Options for papers the emulator sets as a Physical Review one. */
const OTHER_LAYOUTS = [
  'aip',
  'aapm',
  'sor',
  'osa',
  'rmp',
  'galley',
  'endfloats',
  'endfloats*',
  'eqsecnum',
  'superbib',
  'citeautoscript',
  'author-year',
  'linenumbers',
];

export interface RevtexOptions {
  size: 10 | 11 | 12;
  /** 12pt in one column, with the page number at the foot. */
  preprint: boolean;
  twocolumn: boolean;
  tightenlines: boolean;
  /** Physical Review Letters: no section numbers. */
  letters: boolean;
  /** Each affiliation has a number, and each author theirs. */
  superscript: boolean;
  /** Affiliations in one line. */
  runin: boolean;
  /** \preprint's numbers, and \pacs and \keywords, are printed. */
  preprintNumbers: boolean;
  pacs: boolean;
  keywords: boolean;
  /** \footnote's text goes in the list of references. */
  footinbib: boolean;
  /** Articles' titles are in the list too. */
  titles: boolean;
  other: string[];
}

export function revtexOptions(options: string[]): RevtexOptions {
  /** The last of an option and its opposite is the one that counts. */
  const on = (yes: string[], no: string[] = []) =>
    yes.includes(options.findLast((o) => yes.includes(o) || no.includes(o))!);
  const preprint = on(['preprint', 'manuscript'], ['reprint']);
  const pointsize = options.findLast((o) => /^1[012]pt$/.test(o));
  return {
    size: pointsize
      ? (Number.parseInt(pointsize) as 10 | 11 | 12)
      : preprint
        ? 12
        : 10,
    preprint,
    twocolumn: on(['twocolumn', 'reprint'], ['onecolumn', 'preprint']),
    tightenlines: options.includes('tightenlines'),
    letters: options.includes('prl'),
    superscript: on(
      ['superscriptaddress'],
      ['groupedaddress', 'unsortedaddress', 'runinaddress']
    ),
    runin: on(
      ['runinaddress'],
      ['superscriptaddress', 'groupedaddress', 'unsortedaddress']
    ),
    preprintNumbers: on(
      ['preprintnumbers', 'preprint'],
      ['nopreprintnumbers', 'reprint']
    ),
    pacs: on(['showpacs'], ['noshowpacs']),
    keywords: on(['showkeys'], ['noshowkeys']),
    footinbib: !on(['nofootinbib'], ['footinbib']),
    titles: !on(['nolongbibliography'], ['longbibliography']),
    other: options.filter((o) => OTHER_LAYOUTS.includes(o)),
  };
}

export function revtexLayout(
  options: string[]
): Partial<ClassLayout> & Pick<ClassLayout, 'geometry' | 'css'> {
  const { size, preprint, twocolumn, tightenlines, letters, other } =
    revtexOptions(options);
  // The 11pt and 12pt files are a manuscript's, at one and a half spacing.
  const manuscript = size !== 10;
  const stretch = manuscript && !tightenlines ? 1.5 : 1;
  const sizes = Object.fromEntries(
    Object.entries(SIZES[size]).map(([name, s]) => [
      name,
      f(s.fontSize, s.baselineskip * stretch),
    ])
  ) as Sizes;
  // \rtx@apsprl: \normalsize is 10 on 12.
  if (letters && !manuscript) sizes.normalsize = f(10, 12);
  const { fontSize, baselineskip } = sizes.normalsize;
  const base = articleGeometry(classOptions(options));
  return {
    css: [
      'revtex',
      ...(manuscript ? ['manuscript'] : []),
      ...(preprint ? ['preprint'] : []),
      ...(manuscript && tightenlines ? ['tight'] : []),
      ...(letters ? ['letters'] : []),
    ].join(' '),
    geometry: {
      ...base,
      // The text block's place doesn't depend on the paper.
      textWidth: manuscript ? 468 : 510,
      textHeight: manuscript ? 665.5 : 672,
      textLeft: 72.27 - (manuscript ? 0 : 18.06749),
      textTop: 72.27 + (manuscript ? -37 + 12 + 25 : -61 + 25 + 16),
      topskip: 10,
      headsep: manuscript ? 25 : 16,
      footskip: 30,
      ...(preprint ? {} : { folio: false as const }),
      fontSize,
      baselineskip,
      parindent: manuscript ? 15 : 10,
      em: fontSize,
      sizes,
      list: manuscript
        ? {
            topsep: 10,
            partopsep: 3,
            parsep: 5,
            itemsep: 5,
            labelsep: 6,
            leftmargini: 30,
          }
        : {
            topsep: 8,
            partopsep: 2,
            parsep: 4,
            itemsep: 4,
            labelsep: 4,
            leftmargini: 25,
          },
      footnotesep: 1,
      ...(twocolumn
        ? { columnSep: manuscript ? 10 : 18 }
        : { columnSep: undefined }),
    },
    natbib: ['numbers', 'sort&compress'],
    bibliographyStyle: 'apsrev4-2',
    // \p@subsection is \thesection\, and so on: Sec. II A 1.
    sectionNumber: ([a, b, c, d], appendix) =>
      (appendix
        ? [Alph(a), b && String(b), c && alph(c), d && String(d)]
        : [Roman(a), b && Alph(b), c && String(c), d && alph(d)]
      )
        .filter(Boolean)
        .join('\u202f'),
    headingNumber: (counters, appendix) => {
      const n = counters.at(-1)!;
      const levels = appendix
        ? [Alph, String, alph, String]
        : [Roman, Alph, String, alph];
      return `${levels[counters.length - 1](n)}.`;
    },
    numberedLevels: letters ? 0 : 4,
    runIn: new Set(['paragraph', 'subparagraph']),
    indentAfterHeading: true,
    appendixEquations: !letters,
    captions: { figure: 'FIG.\u00a0', table: 'TABLE\u00a0', end: '. ' },
    floatNumber: (float, n) => (float === 'table' ? Roman(n) : String(n)),
    itemizeLabels: ['•', '–', '∗', '·'],
    names: { refname: '' },
    otherOptions: other,
  };
}

/** \@fnsymbol in aps4-2.rtx: the marks of the notes on the title page. */
export function noteMark(n: number): string {
  const symbol = '∗†‡§¶'[(n - 1) % 5];
  return symbol.repeat(Math.floor((n - 1) / 5) + 1);
}

/** An author, an affiliation or a collaboration, with what is noted of it. */
export interface Named {
  text: Node[];
  /** \email, \homepage, \thanks and \altaffiliation, set in one note. */
  notes: { name: string; before: Node[]; text: Node[] }[];
}

/** Authors who share their affiliations: they are written before them. */
export interface AuthorGroup {
  authors: Named[];
  affiliations: Named[];
  collaborations: Named[];
}

export interface RevtexFront {
  title: Node[];
  groups: AuthorGroup[];
  /** \date, \received…, each with the word before it. */
  dates: { word: Node[] | string; text: Node[] }[];
  abstract: Node[] | null;
  keywords: Node[] | null;
  pacs: Node[] | null;
  preprints: Node[][];
}

const mandatory = (c: CommandNode): Node[] =>
  c.args.findLast((a: ArgNode) => !a.optional)?.children ?? [];
const optional = (c: CommandNode): Node[] | undefined =>
  c.args.find((a) => a.optional)?.children;

const NOTES = new Set(['email', 'homepage', 'thanks', 'altaffiliation']);
const DATES: Record<string, string> = {
  date: 'Dated:\u00a0',
  received: 'Received ',
  revised: 'Revised ',
  accepted: 'Accepted ',
  published: 'Published ',
};

/** Everything \maketitle prints, wherever it is written before it. */
export function revtexFront(nodes: Node[]): RevtexFront {
  const front: RevtexFront = {
    title: [],
    groups: [],
    dates: [],
    abstract: null,
    keywords: null,
    pacs: null,
    preprints: [],
  };
  const dates = new Map<string, { word: Node[] | string; text: Node[] }>();
  let last: Named | null = null;
  /** The group being written: one with affiliations takes no more authors. */
  let closed = true;
  const group = (): AuthorGroup => {
    if (closed || !front.groups.length)
      front.groups.push({ authors: [], affiliations: [], collaborations: [] });
    closed = false;
    return front.groups.at(-1)!;
  };
  const visit = (list: Node[]) => {
    for (const n of list) {
      if (n.kind === 'environment') {
        if (n.name === 'document') visit(n.children);
        else if (n.name === 'abstract') front.abstract = n.children;
        continue;
      }
      if (n.kind !== 'command') continue;
      const { name } = n;
      const text = mandatory(n);
      if (name === 'title') front.title = text;
      else if (name === 'author') {
        if (front.groups.at(-1)?.affiliations.length) closed = true;
        group().authors.push((last = { text, notes: [] }));
      } else if (name === 'affiliation') {
        const g = (closed && front.groups.at(-1)) || group();
        g.affiliations.push((last = { text, notes: [] }));
      } else if (name === 'noaffiliation') closed = true;
      else if (name === 'collaboration') {
        const g = front.groups.at(-1) ?? group();
        g.collaborations.push((last = { text, notes: [] }));
        closed = true;
      } else if (NOTES.has(name))
        last?.notes.push({ name, before: optional(n) ?? [], text });
      else if (Object.hasOwn(DATES, name))
        dates.set(name, { word: optional(n) ?? DATES[name], text });
      else if (name === 'keywords') front.keywords = text;
      else if (name === 'pacs') front.pacs = text;
      else if (name === 'preprint') front.preprints.push(text);
    }
  };
  visit(nodes);
  front.dates = Object.keys(DATES).flatMap((d) => dates.get(d) ?? []);
  return front;
}

/**
 * What the class adds to the .bib files, in <job>Notes.bib: how its style
 * sets an entry, and each \footnote as one (aps4-2.rtx \@bibdataout@aps).
 */
export function revtexNotes(
  options: string[],
  footnotes: string[]
): {
  keys: string[];
  bib: string;
} {
  return {
    keys: ['REVTEX42Control', 'apsrev42Control'],
    bib: [
      ...footnotes.map(
        (note, i) => `@FOOTNOTE{Note${i + 1},key="Note${i + 1}",note={${note}}}`
      ),
      '@CONTROL{REVTEX42Control}',
      `@CONTROL{apsrev42Control,author="08",editor="1",pages="0",title="${revtexOptions(options).titles ? '0' : ''}",year="1"}`,
    ].join('\n'),
  };
}
