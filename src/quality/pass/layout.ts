/**
 * What runs past the right edge of the text (#111, ADR 0064): TeX's
 * overfull boxes, measured on the page as it is printed. The document is
 * laid out in a hidden preview at its full size. e2e covers this.
 */
import { PreviewFrame } from '../../render/preview-frame.ts';
import type { PreviewInputs } from '../../render/preview-frame.ts';
import type { Range } from '../../latex/source.ts';

export interface TooWide {
  what: string;
  /** By how much, in points. */
  excess: number;
  range: Range;
}

/** CSS pixels a glyph may hang over without anyone seeing it. */
const TOLERANCE = 1;
const POINTS = 0.75;

const KINDS: [string, string][] = [
  ['table', 'A table'],
  ['pre, .lstlisting', 'A code listing'],
  ['math', 'A formula'],
  ['img, .graphic', 'A figure'],
];

/** The widest first of each block's pieces; blocks in the page's order. */
export async function findTooWide(inputs: PreviewInputs): Promise<TooWide[]> {
  const frame = document.createElement('iframe');
  frame.title = 'Measuring lines';
  frame.setAttribute('aria-hidden', 'true');
  frame.tabIndex = -1;
  frame.srcdoc =
    '<!doctype html><html lang="en"><head></head><body></body></html>';
  frame.style.cssText =
    'position: fixed; left: 0; top: 0; width: 1200px; height: 1000px; visibility: hidden; pointer-events: none; z-index: -1;';
  document.body.append(frame);
  const preview = new PreviewFrame(frame, () => inputs);
  /** Where each drawn text or element comes from. */
  let drawn = new Map<Node, Range>();
  const { marks } = preview;
  const record = marks.drawn;
  marks.drawn = (from, node) => {
    const range = from.range ?? from.runs?.[0];
    if (range) drawn.set(node, { start: range.start, end: range.end });
    record(from, node);
  };
  try {
    // With marks, the page knows its sources.
    preview.setMarks(inputs.source, []);
    await preview.start();
    await preview.loadFor(inputs.source);
    drawn = new Map();
    preview.render();
    const doc = frame.contentDocument!;
    await doc.fonts.ready;
    await Promise.all(
      [...doc.images].map((img) => img.decode().catch(() => undefined))
    );
    return measure(doc.querySelector<HTMLElement>('.latex-document')!, drawn);
  } finally {
    preview.stop();
    frame.remove();
  }
}

function measure(text: HTMLElement, drawn: Map<Node, Range>): TooWide[] {
  const box = text.getBoundingClientRect();
  // The page is scaled by a transform.
  const scale = box.width / text.offsetWidth || 1;
  const style = getComputedStyle(text);
  const edge = box.right - parseFloat(style.paddingRight) * scale;
  const range = text.ownerDocument.createRange();
  const found = new Map<Element, TooWide>();
  for (const [node, source] of drawn) {
    if (!text.contains(node)) continue;
    range.selectNodeContents(node);
    const rects =
      node.nodeType === Node.ELEMENT_NODE
        ? (node as Element).getClientRects()
        : range.getClientRects();
    const right = Math.max(...[...rects].map((r) => r.right));
    const over = (right - edge) / scale;
    if (!(over > TOLERANCE)) continue;
    const el =
      node instanceof Object && 'closest' in node
        ? (node as Element)
        : node.parentElement!;
    const kind = KINDS.find(([selector]) => el.closest(selector));
    const block = kind
      ? el.closest(kind[0])!
      : (el.closest('p, li, h2, h3, h4, div') ?? el);
    const known = found.get(block);
    if (known && known.excess >= over * POINTS) continue;
    found.set(block, {
      what: kind?.[1] ?? 'A line',
      excess: over * POINTS,
      range: source,
    });
  }
  return [...found.values()].sort((a, b) => a.range.start - b.range.start);
}
