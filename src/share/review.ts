import { bibliographyFiles, citedKeys } from '../render/bibliography.ts';
import { subsetBib } from '../references/bib-subset.ts';
import type { Anchor } from '../comments/anchors.ts';
import { findQuote, occurrencesBefore } from './quote-anchor.ts';
import type { ReviewComment, SharedDocument } from './share-link.ts';

/**
 * Share for feedback (ADR 0031): what goes into a review link, and how a
 * reviewer's comments come back as threads. Pure.
 */

export function sharedDocument(input: {
  id: string;
  name: string;
  source: string;
  bibSources: Record<string, string>;
}): SharedDocument {
  // Only the cited entries of the listed files, as a project folder has
  // (ADR 0020): enough for the bibliography, nothing more of the library.
  const cited = citedKeys(input.source);
  const bib: Record<string, string> = {};
  for (const name of new Set(bibliographyFiles(input.source))) {
    const text = input.bibSources[name];
    if (text !== undefined) bib[name] = subsetBib(text, cited);
  }
  return { id: input.id, name: input.name, source: input.source, bib };
}

export function reviewLink(
  origin: string,
  base: string,
  fragment: string
): string {
  return `${origin}${base.endsWith('/') ? base : `${base}/`}review#${fragment}`;
}

export interface ReviewImport {
  items: { anchor: Anchor; text: string }[];
  /** Comments whose quote wasn't found; they go on the first line. */
  unmatched: number;
}

export function importReview(
  source: string,
  comments: ReviewComment[]
): ReviewImport {
  const firstLine = source.split('\n')[0] || source.slice(0, 1);
  const items: ReviewImport['items'] = [];
  let unmatched = 0;
  for (const c of comments) {
    if (!c.text.trim()) continue;
    const found = findQuote(source, c.quote, c.occurrence);
    if (found) {
      items.push({
        anchor: { ...found, quote: source.slice(found.start, found.end) },
        text: c.text,
      });
      continue;
    }
    unmatched++;
    items.push({
      anchor: { start: 0, end: firstLine.length, quote: firstLine },
      text: `On “${c.quote.trim()}”: ${c.text.trim()}`,
    });
  }
  return { items, unmatched };
}

export function importSummary(
  reviewer: string,
  name: string,
  added: number,
  unmatched: number
): string {
  if (!added) return 'That link had no comments in it.';
  const parts = [
    `Added ${added} ${added === 1 ? 'comment' : 'comments'} from ${reviewer || 'a reviewer'} to “${name}”.`,
  ];
  if (unmatched)
    parts.push(
      `${unmatched} ${unmatched === 1 ? 'quote wasn’t' : 'quotes weren’t'} found in the source; ${unmatched === 1 ? 'it is' : 'they are'} on the first line.`
    );
  return parts.join(' ');
}

/**
 * Longer than this, some mail and chat apps break or truncate a link
 * (browsers take far longer ones).
 */
export const LONG_LINK = 8000;

export function shareMessage(length: number, copied: boolean): string {
  const lead = copied ? 'Link copied.' : 'Copy the link below.';
  const parts = [
    `${lead} Anyone with it can read this document and comment; the document is inside the link, nothing is uploaded.`,
  ];
  if (length > LONG_LINK)
    parts.push(
      `It is a long link (${Math.round(length / 1000)}k characters): some mail and chat apps may cut it short, so check it opens.`
    );
  return parts.join(' ');
}

/** Quotes are cut to this many characters; enough to find the place. */
const MAX_QUOTE = 400;

/**
 * What a reviewer selected in the rendered document, and how many copies
 * of it come before (`before`: the document's text up to the selection).
 */
export function reviewQuote(
  before: string,
  selected: string
): { quote: string; occurrence: number } | null {
  let quote = selected.replace(/\s+/g, ' ').trim();
  if (!quote) return null;
  if (quote.length > MAX_QUOTE) {
    const cut = quote.slice(0, MAX_QUOTE);
    quote = cut.slice(
      0,
      cut.lastIndexOf(' ') > 0 ? cut.lastIndexOf(' ') : MAX_QUOTE
    );
  }
  return { quote, occurrence: occurrencesBefore(before, quote) };
}

/** The author opens this in their app; the comments join the document. */
export function replyLink(
  origin: string,
  base: string,
  fragment: string
): string {
  return `${origin}${base.endsWith('/') ? base : `${base}/`}#${fragment}`;
}

export function replyMessage(count: number, copied: boolean): string {
  const what = count === 1 ? 'your comment' : `your ${count} comments`;
  const lead = copied
    ? `Link with ${what} copied.`
    : `Copy the link below: it has ${what}.`;
  return `${lead} Send it to the author; opening it adds them to their copy of the document.`;
}
