import type { Node, RootNode } from '../latex/ast/nodes.ts';
import {
  analyzeDocument,
  packageOptions,
} from '../latex/document/structure.ts';
import { parse } from '../latex/parser/parser.ts';
import { renderDocument } from '../render/render-document.ts';
import type { Finding, Severity } from './finding.ts';
import type { FormatRule } from './pack.ts';

/**
 * The type and margins a funder asks for (ADR 0049), against the page the
 * document really has: the class's, with the geometry package's margins.
 * Pure.
 */

/** TeX points in an inch. */
const INCH = 72.27;
/** Rounding in TeX and in "2cm" said in inches. */
const NEAR = 0.005;

const PAPER = { a4paper: 'A4', letterpaper: 'US Letter' } as const;
/** Paper widths in inches, enough to tell the two apart. */
const WIDTH = { a4paper: 210 / 25.4, letterpaper: 8.5 } as const;

const SMALL = new Set(['tiny', 'scriptsize', 'footnotesize', 'small']);
/** Funders let the type in these be smaller. */
const EXEMPT =
  /^(figure|table|algorithm|tabular|lstlisting|thebibliography)\*?$/;

export function formatFindings(rule: FormatRule, source: string): Finding[] {
  const found: Finding[] = [];
  const add = (severity: Severity, code: string, message: string) => {
    const finding: Finding = { severity, code: `pack/${code}`, message };
    found.push(finding);
    return finding;
  };
  const { geometry: g } = renderDocument(source);
  const { root } = parse(source);
  const { size } = g.options;
  if (rule.minFont && size < rule.minFont)
    add(
      'error',
      'font',
      `The type is ${size}pt; it must be at least ${rule.minFont}pt. ${rule.why} Put ${rule.minFont}pt in the \\documentclass options.`
    );
  else if (size === 11 && rule.minFont === 11)
    add(
      'info',
      'font',
      'LaTeX’s 11pt type is really 10.95pt. Use 12pt if you want no doubt about an 11-point rule.'
    );
  if (rule.maxLinesPerInch && INCH / g.baselineskip > rule.maxLinesPerInch)
    add(
      'error',
      'line-spacing',
      `There are ${(INCH / g.baselineskip).toFixed(2)} lines to the inch; there can be at most ${rule.maxLinesPerInch}. Larger type spaces them further apart.`
    );

  const margins = {
    left: g.textLeft / INCH,
    right: (g.paperWidth - g.textLeft - g.textWidth) / INCH,
    top: g.textTop / INCH,
    bottom: (g.paperHeight - g.textTop - g.textHeight) / INCH,
  };
  const sides = (['left', 'right', 'top', 'bottom'] as const).flatMap((side) =>
    rule.margins?.[side] === undefined
      ? []
      : [{ side, min: rule.margins[side], is: margins[side] }]
  );
  const narrow = sides.filter(({ min, is }) => is < min - NEAR);
  if (narrow.length) {
    const finding = add(
      'error',
      'margins',
      `${narrow
        .map(
          ({ side, min, is }) =>
            `The ${side} margin is ${is.toFixed(2)} in, and must be at least ${inches(min)} in.`
        )
        .join(' ')} ${rule.why}`
    );
    const at = beginDocument(root);
    if (at !== undefined && packageOptions(root.children, 'geometry') === null)
      finding.fix = {
        title: 'Set the margins',
        edit: {
          start: at,
          end: at,
          text: `\\usepackage[${sides.map(({ side, min }) => `${side}=${inches(min)}in`).join(',')}]{geometry}\n`,
        },
      };
  }
  if (rule.paper && Math.abs(g.paperWidth / INCH - WIDTH[rule.paper]) > 0.05)
    add(
      'warning',
      'paper',
      `The page isn’t ${PAPER[rule.paper]}. Put ${rule.paper} in the \\documentclass options.`
    );
  if (rule.noPageNumbers && g.folio !== false) {
    const finding = add(
      'warning',
      'page-numbers',
      `The PDF has page numbers. ${rule.noPageNumbers}`
    );
    const at = beginDocument(root);
    if (at !== undefined)
      finding.fix = {
        title: 'Leave them out',
        edit: { start: at, end: at, text: '\\pagestyle{empty}\n' },
      };
  }
  const small = rule.minFont && smallType(analyzeDocument(root).body);
  if (small)
    found.push({
      severity: 'warning',
      code: 'pack/small-type',
      message: `\\${small.name} makes type smaller than ${rule.minFont}pt. Only figures, tables and their captions can have that.`,
      range: small.range,
    });
  return found;
}

const beginDocument = (root: RootNode): number | undefined =>
  root.children.find((n) => n.kind === 'environment' && n.name === 'document')
    ?.range.start;

const inches = (n: number) => String(Math.ceil(n * 100 - 1e-6) / 100);

/** The first command that shrinks running text. */
function smallType(nodes: Node[]): (Node & { name: string }) | null {
  for (const n of nodes) {
    if (n.kind === 'command' && SMALL.has(n.name)) return n;
    const inside =
      n.kind === 'group'
        ? n.children
        : n.kind === 'environment' && !EXEMPT.test(n.name)
          ? n.children
          : n.kind === 'command'
            ? n.args.flatMap((a) => a.children)
            : [];
    const found = smallType(inside);
    if (found) return found;
  }
  return null;
}
