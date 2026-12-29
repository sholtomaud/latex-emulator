import type { ArgNode, CommandNode, Node } from '../ast/nodes.ts';
import { plainText } from '../document/structure.ts';
import type { TheoremDef } from '../theorems.ts';
import { articleGeometry, classOptions } from './article.ts';
import type { ArticleGeometry, FontSize, PointSize } from './article.ts';
import type { ClassLayout } from './layout.ts';
import { splitAt } from './llncs.ts';
import { Alph, Roman, alph } from './numerals.ts';

/**
 * IEEEtran.cls (IEEE's journals and conferences), as data. Pure. Values are
 * from IEEEtran.cls 1.8b (26 August 2015); lengths it works out for itself
 * are as pdflatex prints them.
 */

const f = (fontSize: number, baselineskip: number): FontSize => ({
  fontSize,
  baselineskip,
});

/** \normalsize \@setfontsize…, for each size option. */
const SIZES: Record<PointSize, ArticleGeometry['sizes']> = {
  10: {
    tiny: f(5, 6),
    scriptsize: f(7, 8),
    footnotesize: f(8, 9),
    small: f(9, 10),
    normalsize: f(10, 12),
    large: f(12, 14),
    Large: f(14, 17),
    LARGE: f(17, 20),
    huge: f(20, 24),
    Huge: f(24, 28),
  },
  11: {
    tiny: f(6, 7),
    scriptsize: f(8, 9),
    footnotesize: f(9, 10.5),
    small: f(10, 12),
    normalsize: f(11, 13.3846),
    large: f(12, 14),
    Large: f(14, 17),
    LARGE: f(17, 20),
    huge: f(20, 24),
    Huge: f(24, 28),
  },
  12: {
    tiny: f(6, 7),
    scriptsize: f(8, 9),
    footnotesize: f(9, 10.5),
    small: f(10, 12),
    normalsize: f(12, 13.92),
    large: f(14, 17),
    Large: f(17, 20),
    LARGE: f(20, 24),
    huge: f(22, 26),
    Huge: f(24, 28),
  },
};

/** \sublargesize: the authors' names. */
export const SUBLARGE: Record<PointSize, FontSize> = {
  10: f(11, 13.4),
  11: f(12, 14),
  12: f(14, 17),
};

/** Lines of text on a page, \topmargin and \headsep; the same on any paper. */
const PAGE = {
  journal: {
    10: [58, -52.93199, 21.342],
    11: [52, -52.59776, 20.29163],
    12: [50, -52.59796, 20.42401],
  },
  conference: {
    10: [56, -55.70636, 18.56761],
    11: [50, -54.67984, 18.20955],
    12: [48, -54.41234, 18.60963],
  },
} as const;

/** Options that lay a paper out in ways the emulator doesn't. */
const OTHER_LAYOUTS = [
  '9pt',
  'onecolumn',
  'draft',
  'draftcls',
  'draftclsnofoot',
  'peerreview',
  'peerreviewca',
  'technote',
  'compsoc',
  'transmag',
  'cspaper',
];

/** \IEEEproof: the heading in italic, and a filled box at its end. */
const PROOF: TheoremDef = {
  title: 'Proof',
  counter: null,
  head: 'it',
  body: 'rm',
  end: ':',
  noteIsTitle: true,
  qed: 'filled',
};

/**
 * How far above TeX's the browser puts a line's baseline: it rounds the
 * font's ascent and descent (80.6% and 19.4%, document-css.ts) and the space
 * over them to whole pixels. In a paper this dense that shows.
 */
function risen(fontSize: number, baselineskip: number): number {
  const px = 96 / 72.27;
  const [fs, line] = [fontSize * px, baselineskip * px];
  const [up, down] = [Math.round(0.806 * fs), Math.round(0.194 * fs)];
  const drawn = Math.floor((line - up - down) / 2) + up;
  return ((line - fs) / 2 + 0.806 * fs - drawn) / px;
}

export function ieeeLayout(
  options: string[]
): Partial<ClassLayout> & Pick<ClassLayout, 'geometry' | 'css'> {
  const conference = options.includes('conference');
  const base = articleGeometry(classOptions(options));
  const { size } = base.options;
  const [lines, topmargin, headsep] =
    PAGE[conference ? 'conference' : 'journal'][size];
  const sizes = SIZES[size];
  const { fontSize, baselineskip } = sizes.normalsize;
  const textWidth = 516;
  return {
    css: conference ? 'ieee conference' : 'ieee',
    geometry: {
      ...base,
      textWidth,
      columnSep: 12,
      textHeight: lines * baselineskip,
      textLeft: (base.paperWidth - textWidth) / 2,
      // \headheight is 12pt.
      textTop: 72.27 + topmargin + 12 + headsep + risen(fontSize, baselineskip),
      topskip: baselineskip,
      headsep,
      folio: false,
      fontSize,
      baselineskip,
      parindent: fontSize,
      em: fontSize,
      sizes,
      list: {
        topsep: 2,
        partopsep: 0,
        parsep: 0,
        itemsep: 0,
        labelsep: 0.6 * fontSize,
        leftmargini: 2 * fontSize,
      },
      footnotesep: 0.7 * sizes.footnotesize.baselineskip,
      family: 'Termes',
    },
    sectionNumber: ([a, b, c, d], appendix) =>
      [
        appendix ? Alph(a) : Roman(a),
        b ? `-${Alph(b)}` : '',
        c ? String(c) : '',
        d ? alph(d) : '',
      ].join(''),
    headingNumber: (counters) => {
      const n = counters.at(-1)!;
      return [`${Roman(n)}.`, `${Alph(n)}.`, `${n})`, `${alph(n)})`][
        counters.length - 1
      ];
    },
    numberedLevels: 4,
    runIn: new Set(['subsubsection', 'paragraph', 'subparagraph']),
    // \@IEEEsectpunct
    runInEnd: ':',
    indentAfterHeading: true,
    captions: {
      figure: 'Fig.\u00a0',
      table: 'TABLE\u00a0',
      end: '.',
      tableEnd: '',
    },
    floatNumber: (float, n) => (float === 'table' ? Roman(n) : String(n)),
    // \citepunct and \citedash: [1], [3]; and [4]–[6], with cite.sty.
    citeNumbers: { between: '], [', dash: ']--[' },
    // \labelitemi is $\scriptstyle\bullet$.
    itemizeLabels: ['•', '–', '∗', '·'],
    enumerateLabel: (depth, n) =>
      `${[String(n), alph(n), Roman(n).toLowerCase(), Alph(n)][depth - 1]})`,
    theorems: { IEEEproof: PROOF },
    // \@begintheorem: \textit{Theorem 1:} and upright text.
    theoremStyle: { head: 'it', body: 'rm', end: ':' },
    // \@IEEEthmcounterinsection: arabic, though \thesection is roman.
    theoremSection: ([n], appendix) => (appendix ? Alph(n) : String(n)),
    // \@IEEENORMtitlevspace and \@IEEEMINtitlevspace.
    titleGap: conference
      ? { nominal: baselineskip, min: 0.75 * baselineskip }
      : { nominal: 2.5 * baselineskip, min: 2 * baselineskip },
    otherOptions: options.filter((o) => OTHER_LAYOUTS.includes(o)),
  };
}

const text = (c: CommandNode, i = 0): Node[] =>
  c.args.filter((a: ArgNode) => !a.optional)[i]?.children ?? [];

/** \author with \IEEEauthorblockN and \IEEEauthorblockA, column by column. */
export function authorColumns(
  author: Node[]
): { kind: 'name' | 'affiliation'; children: Node[] }[][] {
  return splitAt(author, 'and').map((column) =>
    column.flatMap((n) =>
      n.kind === 'command' && /^IEEEauthorblock[NA]$/.test(n.name)
        ? [
            {
              kind: n.name.endsWith('N')
                ? ('name' as const)
                : ('affiliation' as const),
              children: text(n),
            },
          ]
        : []
    )
  );
}

/** What each \thanks says, in order, and the nodes without them. */
export function takeThanks(nodes: Node[]): { rest: Node[]; notes: Node[][] } {
  const notes: Node[][] = [];
  const rest = nodes.flatMap((n): Node[] => {
    if (n.kind === 'group') {
      const inner = takeThanks(n.children);
      notes.push(...inner.notes);
      return [{ ...n, children: inner.rest }];
    }
    if (n.kind !== 'command') return [n];
    if (n.name === 'thanks') {
      notes.push(text(n));
      return [];
    }
    // \IEEEcompsocitemizethanks{\IEEEcompsocthanksitem …}: one for each item.
    if (n.name === 'IEEEcompsocitemizethanks') {
      notes.push(
        ...splitAt(text(n), 'IEEEcompsocthanksitem').filter((part) =>
          part.some((p) => p.kind !== 'space')
        )
      );
      return [];
    }
    if (!n.args.length) return [n];
    const args = n.args.map((a) => {
      const inner = takeThanks(a.children);
      notes.push(...inner.notes);
      return { ...a, children: inner.rest };
    });
    return [{ ...n, args }];
  });
  return { rest, notes };
}

/** What a running head says: \markboth sets it in capitals. */
const headText = (nodes: Node[]): string =>
  nodes
    .map((n) => {
      if (n.kind === 'text') return n.value.toUpperCase();
      if (n.kind === 'special') return n.char === '~' ? ' ' : n.char;
      if (n.kind === 'group') return headText(n.children);
      if (n.kind !== 'command') return n.kind === 'space' ? ' ' : '';
      const inner = n.args.filter((a) => !a.optional).map((a) => a.children);
      return n.name === 'MakeLowercase'
        ? plainText(inner.flat()).toLowerCase()
        : inner.length
          ? inner.map(headText).join('')
          : /^((La)?TeX|[&%$#_])$/.test(n.name)
            ? n.name
            : ' ';
    })
    .join('');

/** \markboth{left}{right}: the running heads. */
export function runningHeads(nodes: Node[]): { left: string; right: string } {
  let found: CommandNode | undefined;
  const visit = (list: Node[]) => {
    for (const n of list)
      if (n.kind === 'command' && n.name === 'markboth') found = n;
      else if (n.kind === 'environment' && n.name === 'document')
        visit(n.children);
  };
  visit(nodes);
  const mark = (i: number) =>
    found ? headText(text(found, i)).replace(/\s+/g, ' ').trim() : '';
  return { left: mark(0), right: mark(1) };
}
