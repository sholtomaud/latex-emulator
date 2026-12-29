import type { Node } from '../ast/nodes.ts';
import { toLatex } from '../ast/to-latex.ts';
import type { Diagnostic } from '../diagnostics.ts';
import { plainText } from '../document/structure.ts';
import { parseKeyval } from '../keyval.ts';
import type { Range } from '../source.ts';
import type { ArticleGeometry } from './article.ts';

/**
 * The geometry package: the page its options give, worked out the way
 * geometry.sty 5.9 does (\Gm@@process and \Gm@detall; the macro each part
 * follows is named beside it). One-sided and one-column, as the rest of the
 * emulator. The tests compare it with what pdflatex logs. Lengths are TeX
 * points.
 */

const INCH = 72.27;
/** article.cls: \headheight 12pt and \headsep 25pt. */
const HEADHEIGHT = 12;
const HEADSEP = 25;

/** TeX points per unit (TeXbook, chapter 10). */
const UNITS: Record<string, number> = {
  pt: 1,
  bp: INCH / 72,
  in: INCH,
  cm: INCH / 2.54,
  mm: INCH / 25.4,
  pc: 12,
  dd: 1238 / 1157,
  cc: (12 * 1238) / 1157,
  sp: 1 / 65536,
};

const mm = (w: number, h: number): [number, number] => [
  w * UNITS.mm,
  h * UNITS.mm,
];
const inch = (w: number, h: number): [number, number] => [w * INCH, h * INCH];

/** \Gm@setsize: the papers people print on. */
const PAPERS: Record<string, [number, number]> = {
  a3paper: mm(297, 420),
  a4paper: mm(210, 297),
  a5paper: mm(148, 210),
  a6paper: mm(105, 148),
  b4paper: mm(250, 353),
  b5paper: mm(176, 250),
  b6paper: mm(125, 176),
  letterpaper: inch(8.5, 11),
  ansiapaper: inch(8.5, 11),
  legalpaper: inch(8.5, 14),
  executivepaper: inch(7.25, 10.5),
};

/** Other names of the same key (\let\KV@Gm@…). */
const ALIASES: Record<string, string> = {
  left: 'lmargin',
  inner: 'lmargin',
  innermargin: 'lmargin',
  right: 'rmargin',
  outer: 'rmargin',
  outermargin: 'rmargin',
  top: 'tmargin',
  bottom: 'bmargin',
  totalwidth: 'width',
  totalheight: 'height',
  body: 'text',
  hratio: 'hmarginratio',
  vratio: 'vmarginratio',
  ratio: 'marginratio',
  head: 'headheight',
  foot: 'footskip',
  papername: 'paper',
};

/** Keys for a pair of others (\Gm@branch): one value sets both. */
const PAIRS: Record<string, [string, string]> = {
  scale: ['hscale', 'vscale'],
  total: ['width', 'height'],
  text: ['textwidth', 'textheight'],
  hmargin: ['lmargin', 'rmargin'],
  vmargin: ['tmargin', 'bmargin'],
  marginratio: ['hmarginratio', 'vmarginratio'],
  papersize: ['paperwidth', 'paperheight'],
  offset: ['hoffset', 'voffset'],
};

/** \Gm@parse@divide: margin, body, margin, with * for "work it out". */
const DIVIDES: Record<string, string[]> = {
  hdivide: ['lmargin', 'width', 'rmargin'],
  vdivide: ['tmargin', 'height', 'bmargin'],
};

const LENGTHS = [
  'lmargin',
  'rmargin',
  'tmargin',
  'bmargin',
  'width',
  'height',
  'textwidth',
  'textheight',
  'paperwidth',
  'paperheight',
  'headheight',
  'headsep',
  'footskip',
  'bindingoffset',
  'columnsep',
  'hoffset',
  'voffset',
] as const;
type LengthKey = (typeof LENGTHS)[number];
const isLength = (key: string): key is LengthKey =>
  (LENGTHS as readonly string[]).includes(key);

/** Keys that change nothing on a page this app lays out. */
const NOTHING =
  /^(driver|dvips|dvipdfmx?|xdvipdfmx|pdftex|luatex|xetex|vtex|verbose|onecolumn|portrait|ignore(all|head|foot|headfoot|mp)|resetpaper|truedimen|marginpar(width|sep)?|nomarginpar|reversemp|reversemarginpar)$/;

interface Settings {
  lengths: Partial<Record<LengthKey, number>>;
  /** Of the paper. */
  scale: { h?: number; v?: number };
  ratio: { h?: [number, number]; v?: [number, number] };
  lines?: number;
  flags: Set<string>;
  paper?: [number, number];
}

/** The page the preamble makes of the class's: its margins and its foot. */
export function applyPreamblePage(
  base: ArticleGeometry,
  nodes: Node[],
  classOptions: string[]
): { geometry: ArticleGeometry; diagnostics: Diagnostic[] } {
  const { geometry, diagnostics } = applyGeometryPackage(
    base,
    nodes,
    classOptions
  );
  const body = nodes.find(
    (n) => n.kind === 'environment' && n.name === 'document'
  );
  const command = [
    ...nodes,
    ...(body?.kind === 'environment' ? body.children : []),
  ].findLast((n) => n.kind === 'command' && n.name === 'pagestyle');
  if (command?.kind !== 'command') return { geometry, diagnostics };
  const style = plainText(command.args[0]?.children ?? []).trim();
  if (style === 'empty')
    return { geometry: { ...geometry, folio: false }, diagnostics };
  if (style !== 'plain')
    diagnostics.push({
      range: command.range,
      severity: 'warning',
      code: 'syntax/page-style',
      message: `The page style “${style}” isn’t supported by the emulator: each page has its number at the foot, as with plain. empty leaves the number out.`,
      source: 'syntax',
    });
  return { geometry, diagnostics };
}

export function applyGeometryPackage(
  base: ArticleGeometry,
  nodes: Node[],
  classOptions: string[]
): { geometry: ArticleGeometry; diagnostics: Diagnostic[] } {
  const written = optionLists(nodes);
  if (!written) return { geometry: base, diagnostics: [] };
  const diagnostics: Diagnostic[] = [];
  const settings: Settings = {
    lengths: {},
    scale: {},
    ratio: {},
    flags: new Set(),
  };
  // geometry reads the class's options too, keeping those it knows. The
  // paper size is in `base` already.
  if (classOptions.includes('landscape')) settings.flags.add('landscape');
  for (const { text, range } of written)
    for (const [key, value] of parseKeyval(text))
      if (!set(settings, key, value, base))
        diagnostics.push({
          range,
          severity: 'warning',
          code: 'syntax/geometry-option',
          message: `The geometry option “${value === null ? key : `${key}=${value}`}” isn’t applied: the emulator doesn’t support it, or its value can’t be read. The PDF’s margins may differ from pdflatex’s.`,
          source: 'syntax',
        });
  if (settings.flags.has('pass')) return { geometry: base, diagnostics };
  const geometry = page(settings, base);
  if (geometry.textWidth <= 0 || geometry.textHeight <= 0) {
    diagnostics.push({
      range: written.at(-1)!.range,
      severity: 'error',
      code: 'syntax/geometry-page',
      message:
        'These margins leave no room for text on the page, so they are ignored. Make them smaller.',
      source: 'syntax',
    });
    return { geometry: base, diagnostics };
  }
  return { geometry, diagnostics };
}

/** What \usepackage[…]{geometry} and \geometry{…} say, in order. */
function optionLists(nodes: Node[]): { text: string; range: Range }[] | null {
  const lists: { text: string; range: Range }[] = [];
  let loaded = false;
  for (const n of nodes) {
    if (n.kind === 'environment' && n.name === 'document') break;
    if (n.kind !== 'command') continue;
    const mandatory = n.args.find((a) => !a.optional);
    if (n.name === 'usepackage') {
      const names = plainText(mandatory?.children ?? []).split(',');
      if (!names.some((name) => name.trim() === 'geometry')) continue;
      loaded = true;
      const optional = n.args.find((a) => a.optional);
      if (optional)
        lists.push({ text: toLatex(optional.children), range: n.range });
    } else if (n.name === 'geometry' && mandatory)
      lists.push({ text: toLatex(mandatory.children), range: n.range });
  }
  return loaded ? lists : null;
}

/** One option. False when it can't be applied. */
function set(
  s: Settings,
  name: string,
  value: string | null,
  base: ArticleGeometry
): boolean {
  const key = ALIASES[name] ?? name;
  const parts = (value ?? '').split(',').map((p) => p.trim());
  if (key === 'margin') {
    // \Gm@branch twice: {horizontal, vertical}.
    const [h, v = h] = parts;
    return set(s, 'hmargin', h, base) && set(s, 'vmargin', v, base);
  }
  if (PAIRS[key]) {
    const [first, second = first] = parts;
    const [a, b] = PAIRS[key];
    return set(s, a, first, base) && set(s, b, second, base);
  }
  if (key === 'divide')
    return set(s, 'hdivide', value, base) && set(s, 'vdivide', value, base);
  if (DIVIDES[key])
    return DIVIDES[key].every(
      (k, i) => !parts[i] || parts[i] === '*' || set(s, k, parts[i], base)
    );
  if (isLength(key)) {
    const length = texLength(value ?? '', base);
    if (length === null) return false;
    s.lengths[key] = length;
    return true;
  }
  if (key === 'hscale' || key === 'vscale' || key === 'lines') {
    const n = Number(value ?? NaN);
    if (!(n > 0)) return false;
    if (key === 'lines') s.lines = n;
    else s.scale[key === 'hscale' ? 'h' : 'v'] = fixed(n);
    return true;
  }
  if (key === 'hmarginratio' || key === 'vmarginratio') {
    const m = /^(\d+)\s*:\s*(\d+)$/.exec(value ?? '');
    if (!m || !Number(m[2])) return false;
    s.ratio[key === 'hmarginratio' ? 'h' : 'v'] = [Number(m[1]), Number(m[2])];
    return true;
  }
  const on = value === null || value === '' || value.toLowerCase() === 'true';
  if (!on && value.toLowerCase() !== 'false' && key !== 'paper')
    return NOTHING.test(key);
  if (key === 'hcentering' || key === 'vcentering' || key === 'centering') {
    if (on && key !== 'vcentering') s.ratio.h = [1, 1];
    if (on && key !== 'hcentering') s.ratio.v = [1, 1];
    return true;
  }
  const paper = key === 'paper' ? value! : key;
  if (PAPERS[paper]) {
    s.paper = PAPERS[paper];
    return true;
  }
  if (key === 'nohead' || key === 'nofoot' || key === 'noheadfoot') {
    if (on && key !== 'nofoot') s.lengths.headheight = s.lengths.headsep = 0;
    if (on && key !== 'nohead') s.lengths.footskip = 0;
    return true;
  }
  const flags = FLAGS[key];
  if (flags) {
    for (const flag of flags)
      if (on) s.flags.add(flag);
      else s.flags.delete(flag);
    return true;
  }
  // Off is how these are here anyway.
  return NOTHING.test(key) || (!on && /^(twoside|twocolumn)$/.test(key));
}

const FLAGS: Record<string, string[]> = {
  includehead: ['head'],
  includefoot: ['foot'],
  includeheadfoot: ['head', 'foot'],
  heightrounded: ['heightrounded'],
  landscape: ['landscape'],
  pass: ['pass'],
};

function texLength(text: string, g: ArticleGeometry): number | null {
  const m =
    /^([-+]?(?:\d+\.?\d*|\.\d+)?)\s*(?:(?:true\s*)?([a-z]{2})|\\([a-z]+))\s*$/i.exec(
      text.trim()
    );
  if (!m) return null;
  const n = /^[-+]?$/.test(m[1]) ? Number(`${m[1]}1`) : Number(m[1]);
  if (m[3] !== undefined) {
    const known: Record<string, number> = {
      paperwidth: g.paperWidth,
      paperheight: g.paperHeight,
      textwidth: g.textWidth,
      textheight: g.textHeight,
      baselineskip: g.baselineskip,
    };
    return known[m[3]] === undefined ? null : n * known[m[3]];
  }
  if (/^[-+]?$/.test(m[1])) return null; // a unit needs a number
  const unit = m[2].toLowerCase();
  if (unit === 'em') return n * g.em;
  if (unit === 'ex') return n * g.em * 0.430555; // cmr10's x-height
  return UNITS[unit] === undefined ? null : n * UNITS[unit];
}

/** \Gm@@process. */
function page(s: Settings, base: ArticleGeometry): ArticleGeometry {
  const { lengths, flags } = s;
  let [paperWidth, paperHeight] = s.paper ?? [
    base.paperWidth,
    base.paperHeight,
  ];
  paperWidth = lengths.paperwidth ?? paperWidth;
  paperHeight = lengths.paperheight ?? paperHeight;
  if (flags.has('landscape'))
    [paperWidth, paperHeight] = [paperHeight, paperWidth];
  const head =
    (lengths.headheight ?? HEADHEIGHT) + (lengths.headsep ?? HEADSEP);
  const footskip = lengths.footskip ?? base.footskip;
  const binding = lengths.bindingoffset ?? 0;
  const inBody =
    (flags.has('head') ? head : 0) + (flags.has('foot') ? footskip : 0);

  // \Gm@adjustbody: \textwidth before width before hscale, and lines last.
  const layoutWidth = paperWidth - binding;
  const width =
    lengths.textwidth ??
    lengths.width ??
    (s.scale.h === undefined ? undefined : s.scale.h * layoutWidth);
  const textHeight =
    s.lines === undefined
      ? lengths.textheight
      : (s.lines - 1) * base.baselineskip + base.topskip;
  const height =
    textHeight === undefined
      ? (lengths.height ??
        (s.scale.v === undefined ? undefined : s.scale.v * paperHeight))
      : textHeight + inBody;

  const h = complete(
    layoutWidth,
    lengths.lmargin,
    width,
    lengths.rmargin,
    s.ratio.h,
    [1, 1]
  );
  const v = complete(
    paperHeight,
    lengths.tmargin,
    height,
    lengths.bmargin,
    s.ratio.v,
    [2, 3]
  );
  let bodyHeight = v.body - inBody;
  if (flags.has('heightrounded'))
    bodyHeight =
      Math.round((bodyHeight - base.topskip) / base.baselineskip) *
        base.baselineskip +
      base.topskip;
  return {
    ...base,
    paperWidth,
    paperHeight,
    textWidth: round(h.body),
    textHeight: round(bodyHeight),
    textLeft: round(h.before + binding + (lengths.hoffset ?? 0)),
    textTop: round(
      v.before + (flags.has('head') ? head : 0) + (lengths.voffset ?? 0)
    ),
    footskip,
    ...(base.columnSep === undefined
      ? {}
      : { columnSep: lengths.columnsep ?? base.columnSep }),
  };
}

/**
 * \Gm@detall: a margin, the body and the other margin, of which any may be
 * missing. The body defaults to 0.7 of the paper (\Gm@Dhscale), and given
 * all three, the margins win.
 */
function complete(
  total: number,
  before: number | undefined,
  body: number | undefined,
  after: number | undefined,
  ratio: [number, number] | undefined,
  usual: [number, number]
): { before: number; body: number } {
  if (before !== undefined && after !== undefined)
    return { before, body: total - before - after };
  if (body !== undefined) {
    if (before !== undefined) return { before, body };
    if (after !== undefined) return { before: total - body - after, body };
  }
  const split = (rest: number, [a, b]: [number, number]) =>
    (rest * a) / (a + b);
  const [a, b] = ratio ?? usual;
  if (body !== undefined || (before === undefined && after === undefined)) {
    const size = body ?? fixed(0.7) * total;
    return { before: split(total - size, [a, b]), body: size };
  }
  // One margin alone: the other follows the ratio, or is the first margin's
  // share of what 0.7 leaves (either way round, as \Gm@detall has it).
  const rest = total - fixed(0.7) * total;
  if (before !== undefined) {
    const other = ratio ? (before * b) / a : split(rest, usual);
    return { before, body: total - before - other };
  }
  const other = ratio ? (after! * a) / b : split(rest, usual);
  return { before: other, body: total - other - after! };
}

const round = (n: number) => Math.round(n * 1e6) / 1e6;
/** A factor as TeX holds it, in 65536ths. */
const fixed = (n: number) => Math.round(n * 65536) / 65536;
