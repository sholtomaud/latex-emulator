import type { Range as SourceRange } from '../latex/source.ts';
import type { HElement } from './hnode.ts';
import { sourceAt, spanIn, textRanges } from './sources.ts';
import type { Run } from './sources.ts';
import markCss from '../styles/document/marks.css?raw';

/** A place in the source to mark on the page (ADR 0043). */
export interface PageMark extends SourceRange {
  kind: 'comment' | 'inserted' | 'deleted';
  focused: boolean;
  /** Shown on hovering a deletion's mark: the page has no text to show it on. */
  title?: string;
}

/** A piece of the page and its source: a text by its runs, or an element. */
interface Piece extends SourceRange {
  node: Node;
  runs?: Run[];
}

/**
 * Marks over the rendered page, which never move its text: text is painted
 * with the CSS Custom Highlight API, whole elements (formulas, figures)
 * with a background, and what has no text of its own (a deletion) with a
 * caret laid over the page. All of it for the screen only.
 */
export class PageMarks {
  /** The source the marks are places in. */
  private source = '';
  private marks: PageMark[] = [];
  /** The source the page was drawn from, and its pieces. */
  private rendered = '';
  private pieces: Piece[] = [];

  style(doc: Document): HTMLStyleElement {
    const style = doc.createElement('style');
    style.textContent = markCss;
    return style;
  }

  set(source: string, marks: PageMark[]) {
    this.source = source;
    this.marks = marks;
  }

  /** The page is about to be drawn from `source`. */
  start(source: string) {
    this.rendered = source;
    this.pieces = [];
  }

  /** toDom()'s listener: `node` was made from `from`. */
  drawn = (from: HElement, node: Node) => {
    const { runs, range } = from;
    if (range) this.pieces.push({ ...range, node });
    else if (runs?.length)
      this.pieces.push({
        start: Math.min(...runs.map((r) => r.start)),
        end: Math.max(...runs.map((r) => r.end)),
        node,
        runs,
      });
  };

  /** Draw the marks, if the page is the text they are in. */
  show(page: HTMLElement) {
    const doc = page.ownerDocument;
    const win = doc.defaultView as (Window & typeof globalThis) | null;
    if (!win) return;
    // Mid-edit the page is an earlier text: what it shows stays until it
    // is drawn again.
    if (this.marks.length && this.source !== this.rendered) return;
    for (const el of page.querySelectorAll('[data-mark]'))
      el.removeAttribute('data-mark');
    page.querySelector('.page-carets')?.remove();
    const highlights = win.CSS?.highlights;
    for (const name of ['comment', 'inserted'])
      for (const suffix of ['', '-focused'])
        highlights?.delete(`${name}${suffix}`);

    const painted = new Map<string, globalThis.Range[]>();
    const carets: HTMLElement[] = [];
    for (const mark of this.marks) {
      const name = `${mark.kind}${mark.focused ? '-focused' : ''}`;
      let shown = false;
      if (mark.kind !== 'deleted')
        for (const piece of this.pieces) {
          if (piece.start >= mark.end || piece.end <= mark.start) continue;
          if (!piece.runs) {
            (piece.node as Element).setAttribute('data-mark', name);
            shown = true;
            continue;
          }
          for (const [from, to] of textRanges(
            piece.runs,
            mark.start,
            mark.end
          )) {
            const range = doc.createRange();
            range.setStart(piece.node, from);
            range.setEnd(piece.node, to);
            painted.set(name, [...(painted.get(name) ?? []), range]);
            shown = true;
          }
        }
      // A change to markup alone draws nothing: say where it is.
      if (!shown && mark.kind !== 'comment') {
        const caret = this.caret(page, mark, name);
        if (caret) carets.push(caret);
      }
    }
    if (highlights && win.Highlight)
      for (const [name, ranges] of painted)
        highlights.set(name, new win.Highlight(...ranges));
    if (carets.length) {
      const layer = doc.createElement('div');
      layer.className = 'page-carets';
      layer.append(...carets);
      page.append(layer);
    }
  }

  private caret(
    page: HTMLElement,
    mark: PageMark,
    name: string
  ): HTMLElement | null {
    const at = this.box(mark.start);
    if (!at) return null;
    const sheet = page.getBoundingClientRect();
    // The page is scaled by a transform, and the caret with it.
    const scale = sheet.width / page.offsetWidth || 1;
    const caret = page.ownerDocument.createElement('span');
    caret.className = 'page-caret';
    caret.dataset.mark = name;
    caret.dataset.source = String(mark.start);
    if (mark.title) caret.title = mark.title;
    caret.style.left = `${(at.x - sheet.left) / scale}px`;
    caret.style.top = `${(at.top - sheet.top) / scale}px`;
    caret.style.height = `${(at.bottom - at.top) / scale}px`;
    return caret;
  }

  /** Where the page shows the source at `offset`, in the frame's window. */
  box(offset: number): { x: number; top: number; bottom: number } | null {
    const i = spanIn(this.pieces, offset);
    if (i === null) return null;
    const { node, runs, start, end } = this.pieces[i];
    if (!runs) {
      const r = (node as Element).getBoundingClientRect();
      return {
        x: offset <= start ? r.left : r.right,
        top: r.top,
        bottom: r.bottom,
      };
    }
    const range = node.ownerDocument!.createRange();
    const length = node.textContent!.length;
    // The character after the place, or the end of the one before it.
    const after =
      offset < end ? textRanges(runs, Math.max(offset, start), end)[0] : null;
    const from = after ? after[0] : Math.max(0, length - 1);
    range.setStart(node, from);
    range.setEnd(node, Math.min(length, from + 1));
    const boxes = range.getClientRects();
    // At a line break a space has two boxes, the second on the next line.
    const r = after ? boxes[boxes.length - 1] : boxes[0];
    if (!r) return null;
    return { x: after ? r.left : r.right, top: r.top, bottom: r.bottom };
  }

  /**
   * The lines of `source` that the page shows, by where each starts, and how
   * far down the frame's window its first piece is; null when the page shows
   * another text.
   */
  places(source: string): { offset: number; top: number }[] | null {
    if (source !== this.rendered || !this.pieces.length) return null;
    const lines = new Set<number>();
    const out: { offset: number; top: number }[] = [];
    for (const { node, runs, start } of this.pieces) {
      const line = source.lastIndexOf('\n', start - 1) + 1;
      if (lines.has(line)) continue;
      let box: DOMRect | undefined;
      if (runs) {
        const range = node.ownerDocument!.createRange();
        range.setStart(node, 0);
        range.setEnd(node, Math.min(1, node.textContent!.length));
        box = range.getClientRects()[0];
      } else box = (node as Element).getBoundingClientRect();
      if (!box?.height) continue;
      lines.add(line);
      out.push({ offset: line, top: box.top });
    }
    return out;
  }

  /** The source of what is drawn at a point of the frame's window. */
  sourceAt(doc: Document, x: number, y: number): number | null {
    const target = doc.elementFromPoint(x, y);
    const caret = target?.closest<HTMLElement>('.page-caret');
    if (caret) return Number(caret.dataset.source);
    const whole = this.pieces.find((p) => !p.runs && p.node.contains(target));
    if (whole) return whole.start;
    const at = doc.caretPositionFromPoint?.(x, y);
    const piece = at && this.pieces.find((p) => p.node === at.offsetNode);
    return piece?.runs ? sourceAt(piece.runs, at!.offset) : null;
  }
}
