/**
 * What makes a paper known (ADR 0062): the pieces the assistant drafts and
 * the author edits, what each asks of the model, and how long it may be.
 * Pure.
 */

export type PieceId =
  | 'summary'
  | 'press'
  | 'bluesky'
  | 'mastodon'
  | 'linkedin'
  | 'x'
  | 'thread'
  | 'visual'
  | 'plan'
  | 'emails'
  | 'talk';

export interface Piece {
  id: PieceId;
  name: string;
  /** What the author gets, in the app's words. */
  about: string;
  /** What the model is asked for. */
  ask: string;
  /** The most characters a post may have, as its platform counts them. */
  limit?: number;
  /** Characters a link counts for there, when that isn't its length. */
  linkCounts?: number;
  /** A page of the platform's own that opens with the text filled in. */
  compose?: string;
}

const POST =
  'Say the one finding that matters most to a reader outside the field, plainly. At most one hashtag, no emoji. End with [LINK].';

export const PIECES: Piece[] = [
  {
    id: 'summary',
    name: 'Plain-language summary',
    about: 'For anyone, in about 150 words.',
    ask: 'Write a plain-language summary of about 150 words for a curious adult with no training in the field: what was asked, what was done, what was found, why it matters, and one limit of the work. No jargon; explain any term that must stay.',
  },
  {
    id: 'press',
    name: 'News piece',
    about: 'In the style of a press release, about 350 words.',
    ask: 'Write a news piece of about 350 words in the style of a university press release: a headline, a first paragraph with the finding, then the background, how it was done, what it means and its limits. Where a quote belongs, write [QUOTE FROM AN AUTHOR about ...]; never write the quote. End with a "Notes to editors" line giving the paper’s title, its authors and [LINK].',
  },
  // Lengths: docs.bsky.app (300 graphemes), docs.joinmastodon.org (500, a
  // link counts as 23), docs.x.com (280, a link counts as 23) and LinkedIn
  // Help (3,000).
  {
    id: 'bluesky',
    name: 'Bluesky post',
    about: 'At most 300 characters.',
    ask: `Write one Bluesky post of at most 200 characters. ${POST}`,
    limit: 300,
    compose: 'https://bsky.app/intent/compose?text=',
  },
  {
    id: 'mastodon',
    name: 'Mastodon post',
    about: 'At most 500 characters on most servers.',
    ask: `Write one Mastodon post of at most 400 characters. ${POST}`,
    limit: 500,
    linkCounts: 23,
  },
  {
    id: 'linkedin',
    name: 'LinkedIn post',
    about: 'For people who could use the work.',
    ask: `Write one LinkedIn post of 80 to 150 words for practitioners who could use the finding: what it changes for them, then how it was found. ${POST}`,
    limit: 3000,
  },
  {
    id: 'x',
    name: 'X post',
    about: 'At most 280 characters.',
    ask: `Write one X post of at most 230 characters. ${POST}`,
    limit: 280,
    linkCounts: 23,
    compose: 'https://x.com/intent/tweet?text=',
  },
  {
    id: 'thread',
    name: 'Thread',
    about: 'Four to six posts, each at most 280 characters.',
    ask: 'Write a thread of four to six posts, each at most 230 characters, with a line holding only --- between posts: the finding and [LINK]; why it was asked; how it was done; what was found, with its size; what it does not show; what comes next. No numbering, no emoji.',
    limit: 280,
    linkCounts: 23,
  },
  {
    id: 'visual',
    name: 'Visual abstract',
    about: 'One page: the question, the method, the finding.',
    ask: 'Give the text of a one-page visual abstract as exactly five lines, each starting with its label: TITLE: (at most 12 words, the finding as a sentence), QUESTION: (at most 25 words), METHOD: (at most 25 words), FINDING: (at most 25 words, with its size), TAKEAWAY: (at most 20 words).',
  },
  {
    id: 'plan',
    name: 'Promotion plan',
    about: 'Who to reach, when and how, with an optional budget.',
    ask: 'Write a promotion plan under these headings, each on its own line: Audiences (who would use this, and what each cares about), Timing (before publication, the day, the first month, later), Communities (kinds of societies, mailing lists, newsletters, blogs and conferences to approach), Paid promotion (optional: what a small budget and a larger one could buy, with the amounts as [AMOUNT]). Under each, short lines starting with "- ". Name a specific outlet, list or event only if you are sure that it exists, and then add "(check)". Never give a person’s name or address.',
  },
  {
    id: 'emails',
    name: 'Outreach emails',
    about: 'One to a journalist, one to a practitioner.',
    ask: 'Write two short emails, each with a "Subject:" line and at most 120 words, with a line holding only --- between them: first to a journalist who covers the subject, then to a practitioner who could use the finding. Start each "Dear [NAME],". Say why it matters to that reader, what was found, and [LINK]. Offer to talk. Sign as [YOUR NAME]. No flattery.',
  },
  {
    id: 'talk',
    name: 'Talk',
    about: 'An outline for about 15 minutes, and slides to start from.',
    ask: 'Write an outline of a 15-minute talk for researchers in neighbouring fields, as 8 to 11 slides. For each: a line starting with "# " that says the slide’s point as a sentence, then at most four lines starting with "- " of at most 12 words, then one line starting with "Notes: " with what to say. Where a figure of the paper belongs, write "- [FIGURE: which one]".',
  },
];

export const pieceOf = (id: PieceId): Piece => PIECES.find((p) => p.id === id)!;

const LINK = /https?:\/\/[^\s<>()]+/g;
const segmenter = new Intl.Segmenter('en', { granularity: 'grapheme' });

/** How long a post is, as its platform counts it. */
export function lengthOf(piece: Piece, text: string): number {
  const counted = piece.linkCounts
    ? text.replace(LINK, 'x'.repeat(piece.linkCounts))
    : text;
  return [...segmenter.segment(counted.trim())].length;
}

/** The posts of a thread; anything else is one part. */
export const partsOf = (piece: Piece, text: string): string[] =>
  piece.id === 'thread'
    ? text
        .split(/^\s*-{3,}\s*$/m)
        .map((t) => t.trim())
        .filter(Boolean)
    : [text.trim()].filter(Boolean);

const count = (n: number) => n.toLocaleString('en');

/** "212 of 300 characters", or which posts are too long. */
export function lengthText(piece: Piece, text: string): string {
  const { limit } = piece;
  if (!limit || !text.trim()) return '';
  const lengths = partsOf(piece, text).map((t) => lengthOf(piece, t));
  if (lengths.length < 2)
    return `${count(lengths[0] ?? 0)} of ${count(limit)} characters${
      (lengths[0] ?? 0) > limit ? ': too long' : ''
    }`;
  const over = lengths.flatMap((n, i) => (n > limit ? [i + 1] : []));
  return `${lengths.length} posts, ${
    over.length
      ? `too long: ${over.join(', ')}`
      : `each within ${count(limit)} characters`
  }`;
}
