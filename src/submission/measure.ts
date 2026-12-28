import { articleGeometry } from '../latex/classes/article.ts';
import type { ArticleGeometry } from '../latex/classes/article.ts';
import { geometryCss } from '../render/document-css.ts';
import { PreviewFrame } from '../render/preview-frame.ts';
import type { PreviewInputs } from '../render/preview-frame.ts';
import type { Measured, PageLayout } from './pack.ts';

/**
 * How many pages a document takes (ADR 0047), measured by laying it out in
 * a hidden preview whose text runs through columns the size of the page's
 * text block. The browser breaks columns by the rules it breaks printed
 * pages with (no split headings, no lone lines), so the count is the PDF's.
 * e2e/specs/submission-packs.spec.ts compares it with a printed PDF.
 */

/** TeX points in an inch. */
const INCH = 72.27;

const COLUMNS_CSS = `
.latex-page {
  width: auto; min-height: 0; margin: 0; padding: 0; transform: none;
}
.latex-document {
  display: block;
  margin-top: 0;
  width: var(--text-width);
  height: var(--text-height);
  column-count: 1;
  column-gap: 0;
  column-fill: auto;
}
.latex-document .pagebreak { break-after: column; }
.latex-document > .footnotes { break-before: column; }
`;

/** The venue's page as the app's geometry, for an estimate. */
function venueGeometry(layout: PageLayout): ArticleGeometry {
  const g = articleGeometry({ size: layout.fontSize, paper: 'letterpaper' });
  return {
    ...g,
    textWidth: (layout.columnWidth * INCH) / layout.fontWidth,
    textHeight: layout.textHeight * INCH,
    baselineskip: layout.leading,
  };
}

export async function measurePages(
  inputs: PreviewInputs,
  layout?: PageLayout
): Promise<Measured> {
  const frame = document.createElement('iframe');
  frame.title = 'Measuring pages';
  frame.setAttribute('aria-hidden', 'true');
  frame.tabIndex = -1;
  frame.srcdoc =
    '<!doctype html><html lang="en"><head></head><body></body></html>';
  frame.style.cssText =
    'position: fixed; left: 0; top: 0; width: 1000px; height: 1000px; visibility: hidden; pointer-events: none; z-index: -1;';
  document.body.append(frame);
  const preview = new PreviewFrame(frame, () => inputs);
  try {
    await preview.start();
    await preview.loadFor(inputs.source);
    preview.render();
    const doc = frame.contentDocument!;
    if (layout)
      preview.geometryStyle!.textContent = geometryCss(venueGeometry(layout));
    const style = doc.createElement('style');
    style.textContent = COLUMNS_CSS;
    doc.head.append(style);
    await doc.fonts.ready;
    await Promise.all(
      [...doc.images].map((img) => img.decode().catch(() => undefined))
    );
    return read(
      doc.querySelector<HTMLElement>('.latex-document')!,
      layout?.columns ?? 1
    );
  } finally {
    preview.stop();
    frame.remove();
  }
}

function read(article: HTMLElement, columns: number): Measured {
  const box = article.getBoundingClientRect();
  /** Where an element ends, in pages from the start. */
  const endOf = (el: Element): number => {
    const last = [...el.getClientRects()].at(-1);
    if (!last) return 0;
    const column = Math.floor((last.left - box.left + 1) / box.width);
    const down = (last.bottom - box.top) / box.height;
    return (column + Math.min(1, Math.max(0, down))) / columns;
  };
  const sections: Measured['sections'] = [{ title: '', end: 0 }];
  let footnotes = 0;
  let pages = 0;
  for (const el of article.children) {
    if (el.classList.contains('footnotes')) {
      // They start a column of their own, so it is how far they reach.
      const start = Math.ceil(pages * columns - 1e-6) / columns;
      footnotes = Math.max(0, endOf(el) - start);
      continue;
    }
    if (el.localName === 'h2') sections.push({ title: titleOf(el), end: 0 });
    pages = Math.max(pages, endOf(el));
    sections.at(-1)!.end = pages;
  }
  return { pages, footnotes, sections };
}

/** A heading's text without its number. */
function titleOf(heading: Element): string {
  const copy = heading.cloneNode(true) as Element;
  copy.querySelector('.secnum')?.remove();
  return (copy.textContent ?? '').trim();
}
