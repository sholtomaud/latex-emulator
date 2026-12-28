import { webUrl } from './paper.ts';
import type { Paper } from './paper.ts';

/**
 * An index's record as CSL-JSON, for a paper with no DOI to look up. The
 * indexes give names whole, so the last word is taken for the family name.
 */
export function paperToCsl(p: Paper): unknown {
  const url = webUrl(p.url);
  return {
    type: p.venue ? 'article-journal' : 'document',
    title: p.title,
    author: p.authors.map(({ name }) => {
      const words = name.split(/\s+/);
      const family = words.pop();
      return words.length
        ? { family, given: words.join(' ') }
        : { literal: name };
    }),
    ...(p.venue ? { 'container-title': p.venue } : {}),
    ...(p.year ? { issued: { 'date-parts': [[Number(p.year)]] } } : {}),
    ...(p.doi ? { DOI: p.doi } : {}),
    ...(url ? { URL: url } : {}),
  };
}
