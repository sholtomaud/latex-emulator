import type { ArticleGeometry } from './article.ts';
import { articleGeometry } from './article.ts';
import type { ClassLayout } from './layout.ts';

/**
 * Conferences whose format is a style file for article, not a class (ADR
 * 0080). The files aren't in TeX Live, so these pages are made from the
 * numbers the venues publish, and can't be held to pdflatex. Pure.
 */
export interface VenueStyle {
  /** The package: acl. */
  package: string;
  options: string[];
}

export const VENUE_STYLE = /^acl$/;

const CM = 72.27 / 2.54;

/** Review copies print no names. */
export const isAnonymous = (style: VenueStyle): boolean =>
  style.options.includes('review');

/**
 * ACLPUB's formatting page: A4, 2.5cm margins, columns 7.7cm wide and 24.7cm
 * high, 0.6cm apart; text in 11pt Times, indented 0.4cm; section titles in
 * 12pt and subsection titles in 11pt bold; the abstract, captions and
 * references in 10pt, and footnotes in 9pt.
 */
export function aclLayout({
  options,
}: VenueStyle): Partial<ClassLayout> & Pick<ClassLayout, 'geometry' | 'css'> {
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
