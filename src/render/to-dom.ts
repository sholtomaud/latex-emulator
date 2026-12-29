import type { HChild, HElement } from './hnode.ts';
import { TEXT } from './sources.ts';

/** Elements the renderer may produce. Anything else is dropped (defence in depth). */
const ALLOWED_TAGS = new Set([
  'article',
  'header',
  'section',
  'div',
  'p',
  'span',
  'em',
  'u',
  'sup',
  'hr',
  'br',
  'h2',
  'h3',
  'h4',
  'h5',
  'ul',
  'ol',
  'li',
  'blockquote',
  'pre',
  'code',
  'table',
  'tbody',
  'tr',
  'td',
  'img',
]);
const ALLOWED_ATTRS = new Set([
  'class',
  'data-env',
  'colspan',
  'alt',
  // What assistive technology is told (src/accessible, ADR 0046).
  'role',
  'aria-level',
  'aria-label',
  'aria-hidden',
  'data-label',
  'data-name',
]);
/**
 * The only inline styles the renderer generates: p{…} widths, image boxes, \vskip,
 * listings' unit widths, margins and rule settings, and algorithms' glyph
 * extents and nesting depth (ADR 0016). Each declaration must be one of
 * these properties with a plain (possibly negative) number in pt or em, or
 * --alg-depth with a whole number.
 */
const SAFE_DECL =
  /^(?:(width|height|margin-left|margin-right|margin-top|--lst-numbersep|--lst-framesep|--lst-framerule|--alg-h|--alg-d|--cap-h|--cap-d): -?\d+(\.\d+)?(pt|em)|--alg-depth: \d+)$/;
const safeStyle = (style: string) =>
  style.split('; ').every((d) => SAFE_DECL.test(d));
/**
 * Image sources are the blob: URLs the preview made for stored images
 * (ADR 0013). Nothing else — no http:, data: or javascript: — gets through.
 */
const SAFE_SRC = /^blob:/;

const MATHML = 'http://www.w3.org/1998/Math/MathML';
/** MathML Core elements the math translator produces (src/latex/math). */
const MATH_TAGS = new Set([
  'math',
  'mrow',
  'mi',
  'mn',
  'mo',
  'mtext',
  'mspace',
  'msup',
  'msub',
  'msubsup',
  'munder',
  'mover',
  'munderover',
  'mfrac',
  'msqrt',
  'mroot',
  'mstyle',
  'mtable',
  'mtr',
  'mtd',
  'merror',
]);
const MATH_ATTRS = new Set([
  'class',
  'display',
  'displaystyle',
  'mathvariant',
  'stretchy',
  'form',
  'fence',
  'movablelimits',
  'accent',
  'accentunder',
  'width',
  'linethickness',
  'minsize',
  'maxsize',
  'columnalign',
  'data-label',
]);

/**
 * Build real DOM from the renderer's tree using only createElement,
 * setAttribute and text nodes, never innerHTML (AGENTS.md §9). `drawn` hears
 * of each node made from one that knows its source (ADR 0043).
 */
export function toDom(
  node: HChild,
  doc: Document,
  drawn?: (from: HElement, node: Node) => void
): Node {
  const made = build(node, doc, drawn);
  if (typeof node !== 'string' && (node.range || node.runs))
    drawn?.(node, made);
  return made;
}

function build(
  node: HChild,
  doc: Document,
  drawn?: (from: HElement, node: Node) => void
): Node {
  if (typeof node === 'string') return doc.createTextNode(node);
  if (node.tag === TEXT) return doc.createTextNode(node.children.join(''));
  if (MATH_TAGS.has(node.tag)) {
    const el = doc.createElementNS(MATHML, node.tag);
    for (const [name, value] of Object.entries(node.attrs))
      if (MATH_ATTRS.has(name)) el.setAttribute(name, value);
    for (const child of node.children) el.appendChild(toDom(child, doc, drawn));
    return el;
  }
  if (!ALLOWED_TAGS.has(node.tag)) return doc.createTextNode('');
  const el = doc.createElement(node.tag);
  for (const [name, value] of Object.entries(node.attrs))
    if (
      ALLOWED_ATTRS.has(name) ||
      (name === 'style' && safeStyle(value)) ||
      (name === 'src' && node.tag === 'img' && SAFE_SRC.test(value))
    )
      el.setAttribute(name, value);
  for (const child of node.children) el.appendChild(toDom(child, doc, drawn));
  return el;
}
