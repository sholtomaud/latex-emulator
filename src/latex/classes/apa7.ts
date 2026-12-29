import type { ArgNode, CommandNode, Node } from '../ast/nodes.ts';
import { keyText } from '../ast/to-latex.ts';
import { articleGeometry, classOptions } from './article.ts';
import type { ArticleGeometry, FontSize, SizeName } from './article.ts';
import type { ClassLayout } from './layout.ts';

/**
 * apa7.cls (the American Psychological Association's manuscripts, 7th
 * edition), as data. Pure. Values are from apa7.cls 2.16, for its man and
 * stu modes.
 */

const INCH = 72.27;
/** \@doublespacing: \linespread{1.655}. */
const SPACING = 1.655;

export interface ApaOptions {
  /** A student's paper: the course on the title page, no running head. */
  student: boolean;
  /** Review without names. */
  mask: boolean;
  floatsintext: boolean;
  repeatTitle: boolean;
  /** natbib with apacite's style. */
  natbib: boolean;
  other: string[];
}

export function apaOptions(options: string[]): ApaOptions {
  const has = (name: string) => options.includes(name);
  const manuscript = has('man') || has('stu');
  return {
    student: has('stu'),
    mask: has('mask'),
    floatsintext: has('floatsintext'),
    repeatTitle: !has('donotrepeattitle'),
    natbib: has('natbib'),
    other: [
      // The class's own default is jou.
      ...(manuscript ? [] : [has('doc') ? 'doc' : 'jou']),
      ...options.filter((o) =>
        ['apacite', 'biblatex', 'tt', 'helv'].includes(o)
      ),
    ],
  };
}

export function apaLayout(
  options: string[]
): Partial<ClassLayout> & Pick<ClassLayout, 'geometry' | 'css'> {
  const { other, natbib, floatsintext } = apaOptions(options);
  const size = options.findLast((o) => /^1[012]pt$/.test(o)) ?? '12pt';
  const paper = options.includes('a4paper') ? 'a4paper' : 'letterpaper';
  const base = articleGeometry(classOptions([size, paper]));
  const sizes = Object.fromEntries(
    Object.entries(base.sizes).map(([name, s]) => [
      name,
      { ...s, baselineskip: s.baselineskip * SPACING },
    ])
  ) as Record<SizeName, FontSize>;
  const geometry: ArticleGeometry = {
    ...base,
    textWidth: base.paperWidth - 2 * INCH,
    textHeight: base.paperHeight - 2 * INCH,
    textLeft: INCH,
    // geometry sets \topmargin for a \headheight of 12pt; then it is 15.2pt.
    textTop: INCH + 3.2,
    // fancyhdr's line has a \strut, 0.3\baselineskip deep.
    headsep: base.headsep + 0.3 * base.baselineskip,
    folio: false,
    baselineskip: sizes.normalsize.baselineskip,
    parindent: 0.5 * INCH,
    sizes,
    footnotesep: 16,
  };
  return {
    css: 'apa',
    geometry,
    // apacite loads it, with natbibapa.
    natbib: natbib ? ['authoryear', 'longnamesfirst', 'sort'] : null,
    ...(natbib ? { bibliographyStyle: 'apacite' } : {}),
    sectionNumber: ([first], appendix) =>
      appendix ? String.fromCharCode(64 + first) : '',
    numberedLevels: 0,
    runInEnd: '.',
    // Its beforeskips are positive.
    indentAfterHeading: true,
    appendixEquations: true,
    appendixFloats: true,
    floatsAtEnd: !floatsintext,
    captions: { figure: 'Figure\u00a0', table: 'Table\u00a0', end: '' },
    names: { refname: 'References' },
    otherOptions: other,
  };
}

export interface ApaFront {
  title: Node[];
  shortTitle: Node[] | null;
  /** The authors, with the numbers of their affiliations. */
  authors: { name: Node[]; marks: Node[] | null }[];
  affiliations: Node[][];
  /** A student's: the course, who teaches it, and when it is due. */
  course: Node[][];
  note: Node[] | null;
  authorNote: Node[] | null;
  abstract: Node[] | null;
  keywords: Node[] | null;
}

const mandatory = (c: CommandNode): Node[] =>
  c.args.findLast((a: ArgNode) => !a.optional)?.children ?? [];

/**
 * etoolbox's \forcsvlist: the parts between commas, each without its braces.
 */
export function csv(nodes: Node[]): Node[][] {
  const parts: Node[][] = [[]];
  for (const n of nodes) {
    if (n.kind !== 'text' || !n.value.includes(',')) {
      parts.at(-1)!.push(n);
      continue;
    }
    let at = 0;
    n.value.split(',').forEach((value, i) => {
      if (i) parts.push([]);
      if (value)
        parts.at(-1)!.push({
          ...n,
          value,
          range: {
            start: n.range.start + at,
            end: n.range.start + at + value.length,
          },
        });
      at += value.length + 1;
    });
  }
  const blank = (n: Node | undefined) =>
    n?.kind === 'space' || n?.kind === 'comment' || n?.kind === 'parbreak';
  return parts
    .map((part) => {
      let [from, to] = [0, part.length];
      while (from < to && blank(part[from])) from++;
      while (to > from && blank(part[to - 1])) to--;
      const [only, ...more] = part.slice(from, to);
      return only?.kind === 'group' && !more.length
        ? only.children
        : part.slice(from, to);
    })
    .filter((part) => part.length);
}

/** What \maketitle prints, wherever it is written. */
export function apaFront(nodes: Node[]): ApaFront {
  const found = new Map<string, CommandNode>();
  const visit = (list: Node[]) => {
    for (const n of list)
      if (n.kind === 'command') found.set(n.name, n);
      else if (n.kind === 'environment' && n.name === 'document')
        visit(n.children);
  };
  visit(nodes);
  const get = (...names: string[]) => {
    const c = names.map((n) => found.get(n)).find((x) => x !== undefined);
    return c ? mandatory(c) : null;
  };
  // \author is \authorsnames.
  const names = found.get('authorsnames') ?? found.get('author');
  const marks = csv(names?.args.find((a) => a.optional)?.children ?? []);
  return {
    title: get('title') ?? [],
    shortTitle: get('shorttitle'),
    authors: csv(names ? mandatory(names) : []).map((name, i) => ({
      name,
      marks: marks[i] ?? null,
    })),
    affiliations: csv(get('authorsaffiliations', 'affiliation') ?? []),
    course: ['course', 'professor', 'duedate'].flatMap((n) => {
      const text = get(n);
      return text ? [text] : [];
    }),
    note: get('note'),
    authorNote: get('authornote'),
    abstract: get('abstract'),
    keywords: get('keywords'),
  };
}

/** The affiliations' numbers, as they are written: 1,2. */
export const markText = (marks: Node[]) =>
  keyText(marks).replace(/[{}\s]/g, '');
