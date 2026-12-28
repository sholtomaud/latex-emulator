/**
 * What stands in the way of someone who can't see the page, or sees it
 * poorly (ADR 0046): found in the rendered document, with where to fix it.
 * Pure.
 */
import type { Range } from '../latex/source.ts';
import type { HElement } from '../render/hnode.ts';
import type { FaintColour } from './contrast.ts';
import {
  classesOf,
  elementsOf,
  has,
  headerRows,
  isDrawing,
  plainText,
  rowsOf,
} from './semantics.ts';

export interface AccessFinding {
  severity: 'warning' | 'info';
  message: string;
  range?: Range;
}

/** Where in the source `el` was written: from its first piece to its last. */
export function rangeOf(el: HElement): Range | undefined {
  if (el.range) return el.range;
  let out: Range | undefined;
  const add = (r: Range) => {
    out = out
      ? { start: Math.min(out.start, r.start), end: Math.max(out.end, r.end) }
      : { start: r.start, end: r.end };
  };
  for (const r of el.runs ?? []) add(r);
  for (const c of el.children)
    if (typeof c !== 'string') {
      const r = rangeOf(c);
      if (r) add(r);
    }
  return out;
}

const looksLikeName = (alt: string, name: string) =>
  alt.toLowerCase() === name.toLowerCase() ||
  /^[\w./-]+\.(png|jpe?g|pdf|svg)$/i.test(alt);

export function accessChecks(
  tree: HElement,
  /** The faint colours of each image that could be read. */
  faint: Record<string, FaintColour[]>
): AccessFinding[] {
  const out: AccessFinding[] = [];
  let level = 1;
  let titled = false;
  const drawn = new Set<string>();

  const image = (el: HElement) => {
    const name = el.tag === 'img' ? el.attrs.alt : plainText(el);
    const alt = el.attrs['data-alt'];
    const range = rangeOf(el);
    if (alt === undefined)
      out.push({
        severity: 'warning',
        message: `“${name}” has no description for people who can’t see it. Write one: \\includegraphics[alt={…}]{…}, or alt={} if it is only decoration.`,
        range,
      });
    else if (alt && looksLikeName(alt, name))
      out.push({
        severity: 'warning',
        message: `“${name}” is described only by a file name. Say what it shows.`,
        range,
      });
    if (drawn.has(name)) return;
    drawn.add(name);
    const colours = faint[name] ?? [];
    if (colours.length)
      out.push({
        severity: 'warning',
        message: `“${name}” has ${colours.length === 1 ? 'a colour that is' : 'colours that are'} hard to see: ${colours
          .slice(0, 4)
          .map((c) => `${c.colour} on ${c.background} (${c.ratio}:1)`)
          .join(', ')}. Graphics need at least 3:1.`,
        range,
      });
  };

  const visit = (el: HElement) => {
    const cls = classesOf(el);
    if (cls.includes('graphic')) return image(el);
    if (cls.includes('title') || cls.includes('els-title')) titled = true;
    if (/^h[2-4]$/.test(el.tag)) {
      const now = Number(el.tag[1]);
      if (now > level + 1)
        out.push({
          severity: 'warning',
          message: `The heading “${plainText(el)}” skips a level: a reader who moves by headings will look for the one missing above it.`,
          range: rangeOf(el),
        });
      level = now;
    }
    if (el.tag === 'table') {
      const rows = rowsOf(el);
      const cells = rows.filter((r) => !isDrawing(r));
      const wide = cells.some(
        (r) =>
          elementsOf(r).filter((c) => !isDrawing(c) && !has(c, 'sep')).length >
          1
      );
      if (cells.length > 1 && wide && !headerRows(rows))
        out.push({
          severity: 'warning',
          message:
            'This table has no header row that can be told apart. If its first row names the columns, put \\midrule or \\hline under it.',
          range: rangeOf(el),
        });
    }
    elementsOf(el).forEach(visit);
  };
  visit(tree);
  if (!titled)
    out.unshift({
      severity: 'warning',
      message:
        'The document has no title on its first page: add \\title{…} and \\maketitle.',
    });
  return out;
}
