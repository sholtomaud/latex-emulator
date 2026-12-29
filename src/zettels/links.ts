/**
 * Which zettels a paragraph draws on (ADR 0070). The links are the app's,
 * never the .tex's: each keeps its paragraph's place and words, follows
 * every edit, and is found again by its words after a change elsewhere.
 * Pure.
 */
import { singleEdit } from '../changes/changes-controller.ts';
import { reanchor, shiftAnchor } from '../comments/anchors.ts';
import type { Anchor } from '../comments/anchors.ts';

export interface ZettelLink {
  /** The note's key in Zotero, which stays when its ID or title changes. */
  key: string;
  /** As they were when linked, for when Zotero isn't there to ask. */
  id: string;
  title: string;
  anchor: Anchor;
}

/** The body: between \begin{document} and \end{document}, else all of it. */
export function bodyRange(source: string): { start: number; end: number } {
  const begin = '\\begin{document}';
  const at = source.indexOf(begin);
  const start = at < 0 ? 0 : at + begin.length;
  const end = source.indexOf('\\end{document}', start);
  return { start, end: end < 0 ? source.length : end };
}

/** The paragraph at an offset: the lines up to a blank one, both ways. */
export function blockAt(source: string, offset: number): Anchor | null {
  const body = bodyRange(source);
  if (offset < body.start || offset > body.end) return null;
  let start = body.start;
  let end = body.end;
  for (const m of source
    .slice(body.start, body.end)
    .matchAll(/\r?\n(?:[ \t]*\r?\n)+/g)) {
    const from = body.start + m.index;
    const to = from + m[0].length;
    if (to <= offset) start = to;
    else if (from >= offset) {
      end = from;
      break;
    } else return null; // on a blank line
  }
  const raw = source.slice(start, end);
  const quote = raw.trim();
  if (!quote) return null;
  start += raw.length - raw.trimStart().length;
  return { start, end: start + quote.length, quote };
}

/** Its paragraph is gone from the text. */
export const isLost = (l: ZettelLink) => l.anchor.start >= l.anchor.end;

export const linksAt = (links: ZettelLink[], block: Anchor | null) =>
  block
    ? links.filter(
        (l) =>
          !isLost(l) && l.anchor.start < block.end && l.anchor.end > block.start
      )
    : [];

/** The links with one more, or the same ones if it is there already. */
export function linkTo(
  links: ZettelLink[],
  { key, id, title }: { key: string; id: string; title: string },
  block: Anchor
): ZettelLink[] {
  return linksAt(links, block).some((l) => l.key === key)
    ? links
    : [...links, { key, id, title, anchor: block }];
}

/** The links after the text changed from `before` to `after`. */
export function followText(
  links: ZettelLink[],
  before: string,
  after: string
): ZettelLink[] {
  if (before === after || !links.length) return links;
  const e = singleEdit(before, after);
  const edit = {
    offset: e.start,
    removed: e.end - e.start,
    inserted: e.text.length,
  };
  return links.map((l) => {
    if (isLost(l)) return found(l, after);
    const { start, end } = shiftAnchor(l.anchor, edit);
    return start < end ? at(l, after, start) : found(l, after);
  });
}

/** The links in a text that changed while nobody was following it. */
export const findAgain = (links: ZettelLink[], source: string) =>
  links.map((l) => found(l, source));

/** Lost, a link keeps its words, to be found by when they come back. */
const at = (l: ZettelLink, source: string, offset: number): ZettelLink => ({
  ...l,
  anchor: blockAt(source, offset) ?? { ...l.anchor, end: l.anchor.start },
});

/** A few letters are found anywhere: they must be a whole paragraph. */
const TELLING = 20;

function found(l: ZettelLink, source: string): ZettelLink {
  const { quote } = l.anchor;
  const place = reanchor(source, {
    ...l.anchor,
    end: l.anchor.start + quote.length,
  });
  const link = at(l, source, place ? place.start : -1);
  return quote.length >= TELLING || link.anchor.quote === quote
    ? link
    : at(l, source, -1);
}

export function parseLinks(value: unknown): ZettelLink[] {
  if (!Array.isArray(value)) return [];
  return value.filter((l): l is ZettelLink => {
    const a = l?.anchor;
    return (
      [l?.key, l?.id, l?.title, a?.quote].every((s) => typeof s === 'string') &&
      [a?.start, a?.end].every(Number.isInteger)
    );
  });
}
