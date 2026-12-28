import type { DocumentClass } from '../document/structure.ts';
import type { TheoremDef } from '../theorems.ts';
import { articleGeometry, classOptions } from './article.ts';
import type { ArticleGeometry } from './article.ts';
import { elsOptions } from './elsarticle.ts';
import { llncsLayout } from './llncs.ts';

/**
 * What a document class decides, as data (ADR 0073): the page, how headings,
 * captions and references are numbered and named, and the environments it
 * defines. The renderer asks this instead of asking which class it is; what
 * a class does to the look alone is in styles/document/<class>.css. Pure.
 */
export interface ClassLayout {
  /** Added to .latex-document, for the class's style sheet. */
  css: string | null;
  geometry: ArticleGeometry;
  /** natbib's options when the class loads it itself. */
  natbib: string[] | null;
  /** \thesection, \thesubsection… as \ref prints them. */
  sectionNumber(counters: number[]): string;
  /** The number as the heading prints it (\@seccntformat), when it differs. */
  headingNumber?(counters: number[]): string;
  /** How many levels are numbered (secnumdepth). */
  numberedLevels: number;
  /** Headings set in the line of the text after them. */
  runIn: ReadonlySet<string>;
  /** Text after a heading keeps its indent (a positive \@startsection skip). */
  indentAfterHeading: boolean;
  captions: {
    figure: string;
    table: string;
    /** Between the number and the text. */
    end: string;
  };
  /** \@biblabel. */
  bibLabel(n: string): string;
  /** Without natbib: runs of three or more numbers become 1–3. */
  citeRanges: boolean;
  itemizeLabels: readonly string[];
  /** Theorem-like environments the class defines. */
  theorems: Record<string, TheoremDef>;
  /** Words the class names with a command, such as \ackname. */
  names: Record<string, string>;
}

export const ARTICLE: Omit<ClassLayout, 'geometry'> = {
  css: null,
  natbib: null,
  sectionNumber: (counters) => counters.join('.'),
  numberedLevels: 3,
  runIn: new Set(['paragraph', 'subparagraph']),
  // article's headings have a negative \@startsection beforeskip, which
  // drops the next paragraph's indent (latex.ltx \@afterindentfalse).
  indentAfterHeading: false,
  captions: { figure: 'Figure\u00a0', table: 'Table\u00a0', end: ': ' },
  bibLabel: (n) => `[${n}]`,
  citeRanges: false,
  itemizeLabels: ['•', '–', '∗', '·'],
  theorems: {},
  names: {},
};

export function classLayout(cls: DocumentClass | undefined): ClassLayout {
  const options = cls?.options ?? [];
  switch (cls?.name) {
    case 'elsarticle': {
      const { size, paper, natbib } = elsOptions(options);
      return {
        ...ARTICLE,
        css: 'elsarticle',
        geometry: articleGeometry({ size, paper }),
        natbib,
        // elsarticle.cls: \@seccntformat puts \@seccntDot (.) after it.
        headingNumber: (counters) => `${counters.join('.')}.`,
        // Its beforeskips are positive.
        indentAfterHeading: true,
      };
    }
    case 'llncs':
      return { ...ARTICLE, ...llncsLayout(options) };
    default:
      return { ...ARTICLE, geometry: articleGeometry(classOptions(options)) };
  }
}
