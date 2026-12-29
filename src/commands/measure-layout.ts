import type { Layout } from './host.ts';
import { countLines } from './line-count.ts';

/** A preview's document as it is laid out now, which is what prints. */
export function measureLayout(preview?: Document | null): Layout | null {
  const article = preview?.querySelector<HTMLElement>('.latex-document');
  if (!article?.offsetHeight) return null;
  // Text only, and not mathematics, whose parts sit at many heights.
  const boxes: DOMRect[] = [];
  const walker = article.ownerDocument.createTreeWalker(
    article,
    NodeFilter.SHOW_TEXT
  );
  const range = article.ownerDocument.createRange();
  while (walker.nextNode()) {
    if (walker.currentNode.parentElement?.closest('math')) continue;
    range.selectNodeContents(walker.currentNode);
    boxes.push(...range.getClientRects());
  }
  const view = article.ownerDocument.defaultView!;
  // --text-height is in points, 96/72 of them to the CSS pixel.
  const page =
    (parseFloat(
      view.getComputedStyle(article).getPropertyValue('--text-height')
    ) *
      96) /
    72;
  return {
    lines: countLines(boxes),
    estimated_pages: page ? Math.ceil(article.offsetHeight / page) : 1,
  };
}
