import type { ArticleGeometry } from './article.ts';
import { articleGeometry } from './article.ts';
import type { ClassLayout } from './layout.ts';

/**
 * Conferences whose format is a style file for article, not a class (ADR
 * 0080, 0081). The files aren't in TeX Live, so these pages are made from the
 * numbers the venues publish, and can't be held to pdflatex. Pure.
 */
export interface VenueStyle {
  /** The package: acl, icml2027. */
  package: string;
  options: string[];
}

export const VENUE_STYLE = /^(acl|icml20\d\d)$/;

export const isIcml = (style: VenueStyle | undefined): boolean =>
  !!style?.package.startsWith('icml');

const INCH = 72.27;
const CM = INCH / 2.54;

type VenueLayout = Partial<ClassLayout> & Pick<ClassLayout, 'geometry' | 'css'>;

/** Review copies print no names. */
export const isAnonymous = (style: VenueStyle): boolean =>
  isIcml(style)
    ? !style.options.includes('accepted')
    : style.options.includes('review');

export const venueLayout = (style: VenueStyle): VenueLayout =>
  isIcml(style) ? icmlLayout() : aclLayout(style);

/**
 * ACLPUB's formatting page: A4, 2.5cm margins, columns 7.7cm wide and 24.7cm
 * high, 0.6cm apart; text in 11pt Times, indented 0.4cm; section titles in
 * 12pt and subsection titles in 11pt bold; the abstract, captions and
 * references in 10pt, and footnotes in 9pt.
 */
function aclLayout({ options }: VenueStyle): VenueLayout {
  const base = articleGeometry({ size: 11, paper: 'a4paper' });
  // Only review copies and preprints are numbered.
  const numbered = options.includes('review') || options.includes('preprint');
  const geometry: ArticleGeometry = {
    ...base,
    textWidth: 16 * CM,
    columnSep: 0.6 * CM,
    textHeight: 24.7 * CM,
    textLeft: 2.5 * CM,
    textTop: 2.5 * CM,
    parindent: 0.4 * CM,
    family: 'Termes',
    ...(numbered ? {} : { folio: false }),
  };
  return {
    css: 'venue acl',
    geometry,
    natbib: ['authoryear'],
    bibliographyStyle: 'acl_natbib',
  };
}

/**
 * ICML's example paper: US letter, text 6.75in wide and 9in high, 0.75in
 * from the left edge and 1in from the top, in two columns 0.25in apart; 10pt
 * Times on 11pt, with a blank line between paragraphs and no indent; section
 * titles in 11pt bold; captions and footnotes in 9pt.
 */
function icmlLayout(): VenueLayout {
  const base = articleGeometry({ size: 10, paper: 'letterpaper' });
  const nine = { fontSize: 9, baselineskip: 10 };
  return {
    css: 'venue icml',
    geometry: {
      ...base,
      textWidth: 6.75 * INCH,
      columnSep: 0.25 * INCH,
      textHeight: 9 * INCH,
      textLeft: 0.75 * INCH,
      textTop: INCH,
      // Not published: how far the running head is above the text.
      headsep: 14,
      parindent: 0,
      baselineskip: 11,
      sizes: {
        ...base.sizes,
        normalsize: { fontSize: 10, baselineskip: 11 },
        small: nine,
        footnotesize: nine,
      },
      family: 'Termes',
    },
    natbib: ['authoryear'],
    headingNumber: (counters) => `${counters.join('.')}.`,
    captions: { figure: 'Figure\u00a0', table: 'Table\u00a0', end: '. ' },
  };
}
