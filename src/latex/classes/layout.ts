import type { DocumentClass } from '../document/structure.ts';
import type { TheoremDef } from '../theorems.ts';
import { acmLayout } from './acmart.ts';
import { apaLayout } from './apa7.ts';
import { articleGeometry, classOptions } from './article.ts';
import type { ArticleGeometry } from './article.ts';
import { elsOptions } from './elsarticle.ts';
import { ieeeLayout } from './ieeetran.ts';
import { llncsLayout } from './llncs.ts';
import { Alph } from './numerals.ts';
import { revtexLayout } from './revtex.ts';
import { venueLayout } from './venues.ts';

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
  /** The style the class chooses for \bibliography without one. */
  bibliographyStyle?: string;
  /** Equations in an appendix are numbered with its letter: (A1). */
  appendixEquations?: boolean;
  /** Figures and tables in an appendix are too. */
  appendixFloats?: boolean;
  /** Tables, then figures, each on a page of its own after the text. */
  floatsAtEnd?: boolean;
  /** report: \chapter is the first level, and other counters are within it. */
  chapters: boolean;
  /** \maketitle and the abstract have pages of their own. */
  titlepage: boolean;
  /**
   * \thesection, \thesubsection… as \ref prints them: \thechapter first,
   * where there are chapters. \appendix makes the first a letter.
   */
  sectionNumber(counters: number[], appendix: boolean): string;
  /** The number as the heading prints it (\@seccntformat), when it differs. */
  headingNumber?(counters: number[], appendix?: boolean): string;
  /** How many levels are numbered (secnumdepth), and in the contents. */
  numberedLevels: number;
  /** Headings set in the line of the text after them. */
  runIn: ReadonlySet<string>;
  /** What ends such a heading, before the space. */
  runInEnd?: string;
  /** Text after a heading keeps its indent (a positive \@startsection skip). */
  indentAfterHeading: boolean;
  captions: {
    figure: string;
    table: string;
    /** Between the number and the text. */
    end: string;
    /** The same for a table's, when it differs. */
    tableEnd?: string;
  };
  /** \thefigure and \thetable, when they aren't 1, 2, 3. */
  floatNumber?(float: 'figure' | 'table' | 'algorithm', n: number): string;
  /** \@biblabel. */
  bibLabel(n: string): string;
  /** How \cite sets several numbers, when not as latex.ltx does. */
  citeNumbers?: CiteNumbers;
  itemizeLabels: readonly string[];
  /** \labelenumi and so on, from depth 1; article's when missing. */
  enumerateLabel?(depth: number, n: number): string;
  /** Theorem-like environments the class defines. */
  theorems: Record<string, TheoremDef>;
  /** How \newtheorem's look, when not as latex.ltx has them. */
  theoremStyle?: Pick<TheoremDef, 'head' | 'body' | 'end'>;
  /** The section's number in a theorem's, when not \thesection. */
  theoremSection?(counters: number[], appendix: boolean): string;
  /** Words the class names with a command, such as \ackname. */
  names: Record<string, string>;
  /**
   * The space under the title is near `nominal` and at least `min` (TeX
   * points), so that the text starts a whole number of lines down the page.
   */
  titleGap?: { nominal: number; min: number };
  /** Options that ask for a layout the emulator doesn't have. */
  otherOptions?: string[];
}

/** How \cite sets several numbers, without natbib. */
export interface CiteNumbers {
  between: string;
  /** In a run of three or more, which `ranges` asks for: 1--3 (\@citeo). */
  dash: string;
  ranges?: boolean;
  /** cite.sty puts them in order. */
  sort?: boolean;
}

export const ARTICLE: Omit<ClassLayout, 'geometry'> = {
  css: null,
  natbib: null,
  chapters: false,
  titlepage: false,
  sectionNumber: ([first, ...rest], appendix) =>
    [appendix ? Alph(first) : first, ...rest].join('.'),
  numberedLevels: 3,
  runIn: new Set(['paragraph', 'subparagraph']),
  // article's headings have a negative \@startsection beforeskip, which
  // drops the next paragraph's indent (latex.ltx \@afterindentfalse).
  indentAfterHeading: false,
  captions: { figure: 'Figure\u00a0', table: 'Table\u00a0', end: ': ' },
  bibLabel: (n) => `[${n}]`,
  itemizeLabels: ['•', '–', '∗', '·'],
  theorems: {},
  names: { refname: 'References' },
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
    case 'IEEEtran':
      return { ...ARTICLE, ...ieeeLayout(options) };
    case 'acmart':
      return { ...ARTICLE, ...acmLayout(options) };
    case 'revtex4-2':
      return { ...ARTICLE, ...revtexLayout(options) };
    case 'apa7':
      return { ...ARTICLE, ...apaLayout(options) };
    case 'report':
      return {
        ...ARTICLE,
        css: 'report',
        geometry: articleGeometry(classOptions(options)),
        chapters: true,
        titlepage: !options.includes('notitlepage'),
        // Chapters, sections and subsections (secnumdepth and tocdepth 2).
        numberedLevels: 3,
        names: { refname: 'Bibliography' },
      };
    default:
      if (cls?.style) return { ...ARTICLE, ...venueLayout(cls.style) };
      return {
        ...ARTICLE,
        geometry: articleGeometry(classOptions(options)),
        titlepage: options.includes('titlepage'),
      };
  }
}
