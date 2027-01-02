/**
 * Locked scrolling in the browser (ADR 0093): the editor and the preview
 * hand themselves over, and report when they scroll or change.
 */
import { ScrollLock } from './scroll-lock.ts';
import type { PreviewFrame } from '../render/preview-frame.ts';
import type { LatexEditor } from '../language/monaco.ts';
import { readPref, writePref } from '../util/browser-prefs.ts';

let editor: LatexEditor | null = null;
let preview: PreviewFrame | null = null;
let sizes: ResizeObserver | null = null;

export const scrollLock = new ScrollLock({
  places() {
    if (!editor || !preview) return null;
    return (
      preview.places(editor.getValue())?.map(({ offset, top }) => ({
        offset,
        page: top,
        editor: editor!.topOf(offset),
      })) ?? null
    );
  },
  readPref,
  writePref,
});

export function lockEditor(e: LatexEditor, host: HTMLElement) {
  editor = e;
  scrollLock.attach('editor', {
    top: () => e.scrollTop(),
    extent: () => ({
      content: e.contentHeight(),
      viewport: host.clientHeight,
    }),
    setTop: (y) => e.setScrollTop(y),
  });
}

/** Called again when the page loads in another window (#306). */
export function lockPage(p: PreviewFrame) {
  const first = preview !== p;
  preview = p;
  const win = p.frame.contentWindow!;
  const root = win.document.documentElement;
  scrollLock.attach('page', {
    top: () => win.scrollY,
    extent: () => ({
      content: root.scrollHeight,
      viewport: p.frame.clientHeight,
    }),
    setTop: (top) =>
      win.scrollTo({ top, left: win.scrollX, behavior: 'instant' }),
  });
  win.addEventListener('scroll', () => scrollLock.scrolled('page'));
  const changed = () => scrollLock.changed();
  // Opened again after it was closed.
  const view = p.frame.ownerDocument.defaultView!;
  sizes?.disconnect();
  sizes = new view.ResizeObserver(() => view.requestAnimationFrame(changed));
  sizes.observe(p.frame);
  if (!first) return;
  for (const event of ['zoom', 'layout', 'rendered'])
    p.addEventListener(event, changed);
}
