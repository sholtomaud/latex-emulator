import { articleGeometry } from '../latex/classes/article.ts';
import type { ArticleGeometry } from '../latex/classes/article.ts';
import { geometryCss } from '../render/document-css.ts';
import { PreviewFrame } from '../render/preview-frame.ts';
import type { PreviewInputs } from '../render/preview-frame.ts';
import type { Measured, MeasuredHeading, PageLayout } from './pack.ts';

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

/**
 * The venue's page as the app's geometry, for an estimate. A document that
 * loads a style the preview has (ADR 0080) is set in the venue's type.
 */
function venueGeometry(
  layout: PageLayout,
  own: ArticleGeometry | null
): ArticleGeometry {
  const g =
    own ?? articleGeometry({ size: layout.fontSize, paper: 'letterpaper' });
  return {
    ...g,
    columnSep: undefined,
    textWidth: (layout.columnWidth * INCH) / (own ? 1 : layout.fontWidth),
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
    if (layout) {
      const venue = doc.querySelector('.latex-document.venue');
      // Its title takes room from both columns, which are the ones below.
      const title = venue?.querySelector<HTMLElement>(':scope > .maketitle');
      if (title) title.style.minHeight = `${2 * title.offsetHeight}px`;
      venue?.classList.remove('twocolumn');
      preview.geometryStyle!.textContent = geometryCss(
        venueGeometry(layout, venue ? preview.geometry : null)
      );
    }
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
  const startOf = (el: Element): number => {
    const first = el.getClientRects()[0];
    if (!first) return 0;
    const column = Math.floor((first.left - box.left + 1) / box.width);
    const down = (first.top - box.top) / box.height;
    return (column + Math.min(1, Math.max(0, down))) / columns;
  };
  const sections: Measured['sections'] = [{ title: '', end: 0 }];
  const headings: MeasuredHeading[] = [];
  let footnotes = 0;
  let pages = 0;
  for (const el of article.children) {
    if (el.classList.contains('footnotes')) {
      // They start a column of their own, so it is how far they reach.
      const start = Math.ceil(pages * columns - 1e-6) / columns;
      footnotes = Math.max(0, endOf(el) - start);
      continue;
    }
    // A break after another sits at the top of the next page, and is no text.
    if (el.classList.contains('pagebreak')) continue;
    if (el.localName === 'h2') sections.push({ title: titleOf(el), end: 0 });
    pages = Math.max(pages, endOf(el));
    sections.at(-1)!.end = pages;
    const level = /^h[234]$/.test(el.localName)
      ? Number(el.localName[1]) - 1
      : null;
    // Whatever this is, it is under every heading still open above it.
    const lines = level ? 0 : linesOf(el);
    for (const h of open(headings, level))
      Object.assign(h, { end: pages, lines: h.lines + lines });
    if (level)
      headings.push({
        level,
        title: titleOf(el),
        start: startOf(el),
        end: pages,
        lines: 0,
      });
  }
  return { pages, footnotes, sections, headings };
}

/** The headings a block, or a heading of this level, comes under. */
function open(
  headings: MeasuredHeading[],
  level: number | null
): MeasuredHeading[] {
  const out: MeasuredHeading[] = [];
  let above = level ?? Infinity;
  for (const h of headings.toReversed())
    if (h.level < above) {
      out.push(h);
      above = h.level;
    }
  return out;
}

/** Lines of text in a block: its paragraphs' heights over their leading. */
function linesOf(el: Element): number {
  const paragraphs = el.matches('p') ? [el] : [...el.querySelectorAll('p')];
  let lines = 0;
  for (const p of paragraphs) {
    let height = 0;
    for (const { height: h } of p.getClientRects()) height += h;
    const leading = parseFloat(getComputedStyle(p).lineHeight);
    if (leading) lines += Math.round(height / leading);
  }
  return lines;
}

/** A heading's text without its number. */
function titleOf(heading: Element): string {
  const copy = heading.cloneNode(true) as Element;
  copy.querySelector('.secnum')?.remove();
  return (copy.textContent ?? '').trim();
}
