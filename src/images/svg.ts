/**
 * The size of an SVG figure from a host page (#122). pdflatex can't read
 * SVG, so the app's own Images refuse it (ADR 0013); an embedding page may
 * supply one for the preview to draw (ADR 0033). Pure: text in, numbers
 * out. The file itself is only ever shown through <img>, where a browser
 * runs no script in it and loads nothing it links to.
 */
export interface SvgInfo {
  type: 'svg';
  /** Its size in bp, at CSS's 96 px to the inch, when it states one. */
  widthBp?: number;
  heightBp?: number;
}

const SVG_NS = 'http://www.w3.org/2000/svg';
/** What may come before the root element: whitespace, <?…?>, comments, a doctype. */
const PROLOG =
  /^(?:\s+|<\?[\s\S]*?\?>|<!--[\s\S]*?-->|<!DOCTYPE[^>[]*(?:\[[\s\S]*?\]\s*)?>)*/i;
const ROOT = /^<svg((?:\s+[\w:.-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*\/?>/;

/** CSS absolute units in bp (1/72 in); a bare number is px. */
const UNIT_BP: Record<string, number> = {
  '': 0.75,
  px: 0.75,
  pt: 1,
  pc: 12,
  in: 72,
  cm: 72 / 2.54,
  mm: 72 / 25.4,
  q: 72 / 101.6,
};

/** An absolute, positive length in bp; undefined for %, em and the like. */
function lengthBp(value: string | undefined): number | undefined {
  const m = /^\s*\+?(\d*\.?\d+(?:e[+-]?\d+)?)([a-z%]*)\s*$/i.exec(value ?? '');
  const unit = m && UNIT_BP[m[2].toLowerCase()];
  const bp = m && unit ? Number(m[1]) * unit : 0;
  return bp > 0 ? Number(bp.toFixed(4)) : undefined;
}

/** The SVG's size, or null for text a browser would not draw as an SVG image. */
export function svgInfo(text: string): SvgInfo | null {
  const start = text.replace(/^\uFEFF/, '');
  const root = ROOT.exec(start.slice(PROLOG.exec(start)![0].length));
  if (!root) return null;
  const attrs = new Map<string, string>();
  for (const m of root[1].matchAll(/([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g))
    attrs.set(m[1], m[2] ?? m[3]);
  if (attrs.get('xmlns') !== SVG_NS) return null;

  const width = lengthBp(attrs.get('width'));
  const height = lengthBp(attrs.get('height'));
  if (width !== undefined && height !== undefined)
    return { type: 'svg', widthBp: width, heightBp: height };
  const [, , w, h] = (attrs.get('viewBox') ?? '')
    .trim()
    .split(/[\s,]+/)
    .map(Number);
  if (!(w > 0 && h > 0)) return { type: 'svg' };
  if (width !== undefined)
    return { type: 'svg', widthBp: width, heightBp: (width * h) / w };
  if (height !== undefined)
    return { type: 'svg', widthBp: (height * w) / h, heightBp: height };
  return { type: 'svg', widthBp: w * 0.75, heightBp: h * 0.75 };
}
