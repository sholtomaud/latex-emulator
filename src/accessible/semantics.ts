/**
 * What assistive technology is told about the page (ADR 0046): roles and
 * labels on the renderer's tree, for the preview and for the tags Chromium
 * puts in the PDF. Nothing here changes what is drawn. Pure.
 */
import type { HChild, HElement } from '../render/hnode.ts';
import { textOf } from '../render/sources.ts';
import { mathText } from './math-text.ts';

export const isElement = (c: HChild): c is HElement => textOf(c) === null;
export const classesOf = (el: HElement) =>
  (el.attrs.class ?? '').split(' ').filter(Boolean);
export const has = (el: HElement, cls: string) => classesOf(el).includes(cls);
export const elementsOf = (el: HElement) => el.children.filter(isElement);
export const plainText = (c: HChild): string =>
  textOf(c) ?? (c as HElement).children.map(plainText).join('');

/** Rows that draw a line; the others hold cells. */
const RULES = ['toprule', 'midrule', 'bottomrule', 'hline'];
/** Cells and rows that only draw or make room. */
export const isDrawing = (el: HElement) =>
  el.tag === 'tr'
    ? classesOf(el).length > 0
    : has(el, 'vrule') || has(el, 'vgap');
/** More rows than this above the line are not a header. */
const MAX_HEADER_ROWS = 3;

/** How many of the table's rows, from the first, are its header. */
export function headerRows(rows: HElement[]): number {
  let count = 0;
  for (const [i, row] of rows.entries()) {
    if (!isDrawing(row)) {
      count++;
      continue;
    }
    if (!count || !RULES.some((r) => has(row, r))) continue;
    const more = rows.slice(i + 1).some((r) => !isDrawing(r));
    return more && count <= MAX_HEADER_ROWS ? count : 0;
  }
  return 0;
}

export const rowsOf = (table: HElement) =>
  elementsOf(table).flatMap((body) => elementsOf(body));

const withAttrs = (el: HElement, attrs: Record<string, string>): HElement => ({
  ...el,
  attrs: { ...el.attrs, ...attrs },
});

function table(el: HElement): HElement {
  const header = headerRows(rowsOf(el));
  let seen = 0;
  const row = (tr: HElement): HElement => {
    if (isDrawing(tr)) return withAttrs(tr, { 'aria-hidden': 'true' });
    const isHeader = seen++ < header;
    return {
      ...tr,
      children: elementsOf(tr).map((td) =>
        isDrawing(td)
          ? withAttrs(td, { 'aria-hidden': 'true' })
          : describe(
              isHeader && plainText(td).trim()
                ? withAttrs(td, { role: 'columnheader' })
                : td
            )
      ),
    };
  };
  return {
    ...withAttrs(el, { role: 'table' }),
    children: elementsOf(el).map((body) => ({
      ...body,
      children: elementsOf(body).map(row),
    })),
  };
}

const HEADINGS: Record<string, string> = {
  title: '1',
  'els-title': '1',
  'abstract-title': '2',
  'els-abstract-title': '2',
};

/** A listing's code, a line at a time, without its line numbers. */
export const codeText = (el: HElement): string =>
  elementsOf(el)
    .map((line) =>
      codeOf({
        ...line,
        children: line.children.filter(
          (c) => !isElement(c) || !has(c, 'lst-num')
        ),
      }).trimEnd()
    )
    .join('\n');

/** A character's width in listings, in em: basewidth's fixed and flexible. */
const FIXED = 0.6;
const FLEXIBLE = 0.45;

/**
 * What a piece of a listing says. Spaces are boxes of their width; where the
 * columns are flexible, a box makes up what a real space before it lacks.
 */
export const codeOf = (c: HChild): string => {
  const text = textOf(c);
  if (text !== null) return text;
  let out = '';
  for (const child of (c as HElement).children) {
    if (!isElement(child) || !has(child, 'lst-sp')) {
      out += codeOf(child);
      continue;
    }
    const style = child.attrs.style ?? '';
    const width = Number(/(?:^|; )width: ([\d.]+)em/.exec(style)?.[1] ?? 0);
    out += ' '.repeat(
      out.endsWith(' ')
        ? Math.round(width / FLEXIBLE)
        : Math.max(1, Math.round(width / FIXED))
    );
  }
  return out;
};

/**
 * `node` with its roles and labels. `data-label` is what a formula or a
 * listing says in a PDF, which can hold neither MathML nor code whose
 * letters are placed one by one; it is used only while printing.
 */
export function describe<T extends HChild>(node: T): T;
export function describe(node: HChild): HChild {
  if (!isElement(node)) return node;
  if (node.tag === 'math')
    return withAttrs(node, { 'data-label': mathText(node) });
  if (node.tag === 'table') return table(node);
  if (node.tag === 'img')
    return withAttrs(node, {
      alt: node.attrs['data-alt'] ?? node.attrs.alt,
      'data-name': node.attrs.alt,
    });
  const el = { ...node, children: node.children.map((c) => describe(c)) };
  const cls = classesOf(el);
  const level = cls.map((c) => HEADINGS[c]).find(Boolean);
  if (level) return withAttrs(el, { role: 'heading', 'aria-level': level });
  if (cls.includes('placeholder'))
    return withAttrs(el, {
      role: 'img',
      'aria-label': node.attrs['data-alt'] ?? plainText(node),
    });
  if (cls.includes('caption')) return withAttrs(el, { role: 'paragraph' });
  if (cls.includes('toc')) return withAttrs(el, { role: 'list' });
  if (cls.some((c) => /^toc-(sub)*section$/.test(c)))
    return withAttrs(el, { role: 'listitem' });
  if (cls.includes('toc-leaders'))
    return withAttrs(el, { 'aria-hidden': 'true' });
  if (cls.includes('footnotes'))
    return withAttrs(el, { role: 'doc-endnotes', 'aria-label': 'Footnotes' });
  if (cls.includes('lst-code'))
    return withAttrs(el, { 'data-label': codeText(node) });
  if (cls.includes('lstinline'))
    return withAttrs(el, { 'data-label': codeOf(node) });
  return el;
}
