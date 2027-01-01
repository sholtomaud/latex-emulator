/**
 * Matching the editor and the page by the places of the source each shows
 * (ADR 0093), not by how far down each is: a figure is one line in one and
 * half a page in the other. Heights are pixels from a view's top. Pure.
 */

/** A place in the source, and how far down each view shows it. */
export interface Place {
  offset: number;
  editor: number;
  page: number;
}

export interface Extent {
  /** The height of everything in the view, and of what it shows at once. */
  content: number;
  viewport: number;
}

const ends = ({ content, viewport }: Extent) => {
  const max = Math.max(0, content - viewport);
  return { max, ramp: Math.min(viewport, max) };
};

/**
 * The height that is matched in the other view: the top of what is shown.
 * Over the last screenful it slides to the foot, so that the ends of both
 * views are reached together.
 */
export function readingLine(top: number, e: Extent): number {
  const { max, ramp } = ends(e);
  const over = top - (max - ramp);
  return over > 0 && ramp ? top + (over / ramp) * e.viewport : top;
}

/** Where to scroll for that height to be the reading line. */
export function scrollFor(line: number, e: Extent): number {
  const { max, ramp } = ends(e);
  const over = line - (max - ramp);
  const top =
    over > 0 && ramp ? max - ramp + over / (1 + e.viewport / ramp) : line;
  return Math.min(max, Math.max(0, top));
}

/** The height that goes with `y`, between the pairs around it, in order. */
export function convert(
  pairs: readonly { from: number; to: number }[],
  y: number
): number {
  let low = 0;
  let high = pairs.length;
  while (low < high) {
    const mid = (low + high) >> 1;
    if (pairs[mid].from < y) low = mid + 1;
    else high = mid;
  }
  const after = pairs[low];
  const before = pairs[low - 1];
  if (!after) return before?.to ?? 0;
  if (!before || after.from === y) return after.to;
  const part = (y - before.from) / (after.from - before.from);
  return before.to + part * (after.to - before.to);
}

/**
 * The most places that go down the page in the source's order. What the
 * page sets elsewhere (footnotes at its end) is left out.
 */
export function rising(places: Place[]): Place[] {
  const sorted = [...places].sort((a, b) => a.offset - b.offset);
  // The longest rising run: `tails[n]` ends the lowest one of n + 1 places.
  const tails: number[] = [];
  const previous: number[] = [];
  for (const [i, place] of sorted.entries()) {
    let low = 0;
    let high = tails.length;
    while (low < high) {
      const mid = (low + high) >> 1;
      if (sorted[tails[mid]].page <= place.page) low = mid + 1;
      else high = mid;
    }
    previous[i] = low ? tails[low - 1] : -1;
    tails[low] = i;
  }
  const out: Place[] = [];
  for (let i = tails.at(-1) ?? -1; i >= 0; i = previous[i]) out.push(sorted[i]);
  return out.reverse();
}
