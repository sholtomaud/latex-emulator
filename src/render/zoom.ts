import { fitScale } from './fit-scale.ts';

/**
 * How big the preview shows the page (#127). It is the screen's business
 * only: the page is always laid out at full size and scaled with a
 * transform, so no zoom changes a line break or the PDF.
 *  - `auto`: fits the pane's width, never larger than 100%.
 *  - `width`: fills the pane's width, enlarging the page if there is room.
 *  - `text`: fills it with the text block, leaving LaTeX's wide margins
 *    out of view: the largest whole lines the pane can show.
 *  - a number: that scale, 1 being 100%.
 */
export type Zoom = 'auto' | 'width' | 'text' | number;

/** The levels the zoom menu offers and the buttons step through. */
export const ZOOM_LEVELS = [
  0.25, 0.5, 0.75, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3, 4,
] as const;

export const MIN_ZOOM = 0.25;
export const MAX_ZOOM = 4;

/** Scales closer than this read as the same percentage. */
const SAME = 0.005;

export function clampZoom(scale: number): number {
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, scale));
}

/**
 * The scale `zoom` gives a page, `textWidth` px of it text, in a pane of
 * `containerWidth` px.
 */
export function zoomScale(
  zoom: Zoom,
  containerWidth: number,
  pageWidth: number,
  gutter: number,
  textWidth = pageWidth
): number {
  if (zoom === 'auto') return fitScale(containerWidth, pageWidth, gutter);
  if (typeof zoom === 'number') return zoom;
  const shown = zoom === 'text' ? textWidth : pageWidth;
  if (containerWidth <= 0 || shown <= 0) return 1;
  return clampZoom((containerWidth - 2 * gutter) / shown);
}

/** Smaller than this, a page's text is hard to read. */
const READABLE = 0.65;

/**
 * Automatic, for a pane that is often narrow (#305): where the whole page
 * would be too small to read, the text fills the pane instead, at 100% at
 * most. Returns the zoom to use in place of `auto`.
 */
export function readableZoom(
  containerWidth: number,
  pageWidth: number,
  gutter: number,
  textWidth: number
): { zoom: 'auto' | 'text'; scale: number } {
  const whole = fitScale(containerWidth, pageWidth, gutter);
  if (whole >= READABLE) return { zoom: 'auto', scale: whole };
  const text = zoomScale('text', containerWidth, pageWidth, gutter, textWidth);
  return { zoom: 'text', scale: Math.min(1, text) };
}

/** The next level up (1) or down (-1) from the scale now shown. */
export function stepZoom(scale: number, direction: 1 | -1): number {
  if (direction === 1)
    return ZOOM_LEVELS.find((level) => level > scale + SAME) ?? MAX_ZOOM;
  return ZOOM_LEVELS.findLast((level) => level < scale - SAME) ?? MIN_ZOOM;
}

/**
 * The scale after a Ctrl+wheel turn. A trackpad pinch arrives as many such
 * events of a few pixels, a mouse wheel as one of 100 or more: capping the
 * turn makes a pinch smooth and a notch about a fifth.
 */
export function wheelZoom(scale: number, deltaY: number): number {
  const turn = Math.min(20, Math.max(-20, deltaY));
  return clampZoom(scale * Math.exp(-turn / 100));
}

/** Ctrl/⌘ with + (or = on its key), - and 0, as in PDF viewers. */
export function zoomKey(e: {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
}): 'in' | 'out' | 'reset' | null {
  if (!(e.ctrlKey || e.metaKey) || e.altKey) return null;
  if (e.key === '+' || e.key === '=') return 'in';
  if (e.key === '-') return 'out';
  if (e.key === '0') return 'reset';
  return null;
}

/** A remembered zoom (its String()), or `auto` if it isn't one. */
export function parseZoom(text: string | null): Zoom {
  if (text === 'width' || text === 'text') return text;
  const scale = Number(text);
  return Number.isFinite(scale) && scale > 0 ? clampZoom(scale) : 'auto';
}

export function percent(scale: number): string {
  return `${Math.round(scale * 100)}%`;
}
