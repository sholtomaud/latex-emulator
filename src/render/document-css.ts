import type { ArticleGeometry, SizeName } from '../latex/classes/article.ts';
import { columnWidth, toBp } from '../latex/classes/article.ts';
import { formatToday } from './typeset-text.ts';
import { stampHeading } from '../workspace/versions.ts';

/**
 * Latin Modern's typographic ascent/descent (OS/2 sTypo, 806/194 per 1000).
 * Pinned with @font-face overrides so every browser and platform puts the
 * baseline at the same place in a line box, which the spacing model relies on.
 */
export const FONT_ASCENT = 0.806;
export const FONT_DESCENT = 0.194;
/** cmr10's x-height: 1ex = 0.430555em (TeX fontdimen 5). */
const EX = 0.430555;

export interface FontFace {
  file: string;
  family: string;
  weight: 400 | 700;
  style: 'normal' | 'italic';
  /**
   * The face's space advance (1/1000 em) when its no-break space is wider:
   * a tie font (scripts/make-tie-fonts.ts) then sets U+00A0 to this width,
   * as TeX's ~ is an ordinary interword space.
   */
  tie?: number;
}

/** Optical sizes as LaTeX uses them: 10 for text, 12 for headings, 17 for the title. */
export const FONT_FACES: FontFace[] = [
  // Latin Modern Math (GUST Font License): the OpenType MATH font MathML uses.
  {
    file: 'latinmodern-math',
    family: 'Latin Modern Math',
    weight: 400,
    style: 'normal',
  },
  {
    file: 'lmroman10-regular',
    family: 'LM Roman 10',
    weight: 400,
    style: 'normal',
    tie: 333,
  },
  {
    file: 'lmroman10-italic',
    family: 'LM Roman 10',
    weight: 400,
    style: 'italic',
    tie: 358,
  },
  {
    file: 'lmroman10-bold',
    family: 'LM Roman 10',
    weight: 700,
    style: 'normal',
    tie: 383,
  },
  {
    file: 'lmroman10-bolditalic',
    family: 'LM Roman 10',
    weight: 700,
    style: 'italic',
    tie: 414,
  },
  // cmr9: what TeX sets 9pt text in, wider than cmr10.
  {
    file: 'lmroman9-regular',
    family: 'LM Roman 9',
    weight: 400,
    style: 'normal',
    tie: 343,
  },
  {
    file: 'lmroman9-italic',
    family: 'LM Roman 9',
    weight: 400,
    style: 'italic',
    tie: 367,
  },
  {
    file: 'lmroman9-bold',
    family: 'LM Roman 9',
    weight: 700,
    style: 'normal',
    tie: 394,
  },
  {
    file: 'lmroman12-regular',
    family: 'LM Roman 12',
    weight: 400,
    style: 'normal',
    tie: 326,
  },
  {
    file: 'lmroman12-italic',
    family: 'LM Roman 12',
    weight: 400,
    style: 'italic',
    tie: 350,
  },
  {
    file: 'lmroman12-bold',
    family: 'LM Roman 12',
    weight: 700,
    style: 'normal',
    tie: 375,
  },
  {
    file: 'lmroman17-regular',
    family: 'LM Roman 17',
    weight: 400,
    style: 'normal',
    tie: 302,
  },
  {
    file: 'lmromancaps10-regular',
    family: 'LM Roman Caps 10',
    weight: 400,
    style: 'normal',
    tie: 378,
  },
  {
    file: 'lmromanslant10-regular',
    family: 'LM Roman Slanted 10',
    weight: 400,
    style: 'normal',
    tie: 333,
  },
  {
    file: 'lmmono10-regular',
    family: 'LM Mono 10',
    weight: 400,
    style: 'normal',
  },
  {
    file: 'lmmono10-italic',
    family: 'LM Mono 10',
    weight: 400,
    style: 'italic',
  },
  {
    file: 'lmsans10-regular',
    family: 'LM Sans 10',
    weight: 400,
    style: 'normal',
    tie: 333,
  },
  {
    file: 'lmsans10-bold',
    family: 'LM Sans 10',
    weight: 700,
    style: 'normal',
    tie: 367,
  },
];

/** The URW Times that TeX's ptm is, for classes set in Times. */
const TERMES = (['regular', 'italic', 'bold', 'bolditalic'] as const).map(
  (cut): FontFace => ({
    file: `termes-${cut}`,
    family: 'Termes',
    weight: cut.startsWith('bold') ? 700 : 400,
    style: cut.endsWith('italic') ? 'italic' : 'normal',
    tie: 250,
  })
);
FONT_FACES.push(...TERMES, {
  file: 'termescaps-regular',
  family: 'Termes Caps',
  weight: 400,
  style: 'normal',
  tie: 250,
});

/** Linux Libertine and the fonts that go with it, for ACM's papers. */
FONT_FACES.push(
  ...(['regular', 'italic', 'bold', 'bolditalic'] as const).map(
    (cut): FontFace => ({
      file: `libertine-${cut}`,
      family: 'Libertine',
      weight: cut.startsWith('bold') ? 700 : 400,
      style: cut.endsWith('italic') ? 'italic' : 'normal',
    })
  ),
  ...(['regular', 'italic', 'bold'] as const).map((cut): FontFace => ({
    file: `biolinum-${cut}`,
    family: 'Biolinum',
    weight: cut === 'bold' ? 700 : 400,
    style: cut === 'italic' ? 'italic' : 'normal',
  })),
  {
    file: 'inconsolata-regular',
    family: 'Inconsolata',
    weight: 400,
    style: 'normal',
  },
  {
    file: 'libertinus-math',
    family: 'Libertinus Math',
    weight: 400,
    style: 'normal',
  }
);

/** @font-face rules; `urls` maps a face's `file` to its served URL. */
export function fontFaceCss(urls: Record<string, string>): string {
  const face = (f: FontFace, extra: string, url: string, format: string) =>
    `@font-face { font-family: '${f.family}'; font-weight: ${f.weight}; font-style: ${f.style}; ` +
    `font-display: block; ascent-override: ${pct(FONT_ASCENT)}; descent-override: ${pct(FONT_DESCENT)}; line-gap-override: 0%; ` +
    `${extra}src: url(${JSON.stringify(url)}) format('${format}'); }`;
  return FONT_FACES.filter((f) => urls[f.file])
    .flatMap((f) => {
      const tie = f.tie && urls[`tie-${f.tie}`];
      // Declared after the face, so it wins for U+00A0 (the later face does).
      return tie
        ? [
            face(f, '', urls[f.file], 'woff2'),
            face(f, 'unicode-range: U+00A0; ', tie, 'truetype'),
          ]
        : [face(f, '', urls[f.file], 'woff2')];
    })
    .join('\n');
}

const pct = (n: number) => `${Math.round(n * 1000) / 10}%`;
const pt = (texPt: number) => `${round(toBp(texPt))}pt`;
const round = (n: number) => Math.round(n * 10000) / 10000;

/** Displayed-equation skips (\abovedisplayskip natural size) from size1x.clo. */
const ABOVE_DISPLAY: Record<number, number> = { 10: 10, 11: 11, 12: 12 };

/**
 * Custom properties and @page rules derived from the class geometry. The
 * static rules in styles/document/*.css consume these variables.
 */
export function geometryCss(geometry: ArticleGeometry): string {
  const g = printedPage(geometry);
  const ex = EX * g.fontSize;
  const em = g.em;
  const { list } = g;
  const sizeVars = (Object.keys(g.sizes) as SizeName[])
    .map(
      (s) =>
        `  --fs-${s}: ${pt(g.sizes[s].fontSize)};\n  --lh-${s}: ${pt(g.sizes[s].baselineskip)};`
    )
    .join('\n');

  const right = g.paperWidth - g.textLeft - g.textWidth;
  const bottom = g.paperHeight - g.textTop - g.textHeight;
  // Page number: its baseline sits \footskip below the text block.
  const footBaselineInLine =
    (g.baselineskip - g.fontSize) / 2 + FONT_ASCENT * g.fontSize;

  const vars = [
    // One TeX point, for lengths in the classes' own style sheets.
    `  --pt: ${pt(1)};`,
    `  --paper-width: ${pt(g.paperWidth)};`,
    `  --paper-height: ${pt(g.paperHeight)};`,
    `  --text-left: ${pt(g.textLeft)};`,
    `  --text-top: ${pt(g.textTop)};`,
    `  --text-width: ${pt(g.textWidth)};`,
    `  --text-height: ${pt(g.textHeight)};`,
    ...(g.columnSep === undefined
      ? []
      : [
          `  --columnsep: ${pt(g.columnSep)};`,
          `  --columnwidth: ${pt(columnWidth(g))};`,
          `  --topskip: ${pt(g.topskip)};`,
        ]),
    `  --fs: ${pt(g.fontSize)};`,
    `  --lh: ${pt(g.baselineskip)};`,
    `  --parindent: ${pt(g.parindent)};`,
    // Blocks add their own leading above the first baseline (see base.css), so
    // shift the text block up by \baselineskip − \topskip.
    `  --first-line-offset: ${pt(g.columnSep === undefined ? g.topskip - g.baselineskip : 0)};`,
    sizeVars,
    `  --rm-family: '${g.family ?? (g.options.size === 12 ? 'LM Roman 12' : 'LM Roman 10')}';`,
    `  --section-before: ${pt(3.5 * ex)};`,
    `  --section-after: ${pt(2.3 * ex)};`,
    `  --subsection-before: ${pt(3.25 * ex)};`,
    `  --subsection-after: ${pt(1.5 * ex)};`,
    // \\maketitle: \\null (a line at \\topskip), \\vskip 2em, then the title.
    `  --title-before: ${pt(2 * em + g.baselineskip)};`,
    `  --author-before: ${pt(1.5 * em)};`,
    `  --date-before: ${pt(1 * em)};`,
    `  --title-after: ${pt(list.topsep + list.partopsep + 1.5 * em)};`,
    `  --topsep: ${pt(list.topsep)};`,
    `  --partopsep: ${pt(list.partopsep)};`,
    `  --parsep: ${pt(list.parsep)};`,
    `  --itemsep: ${pt(list.itemsep)};`,
    `  --labelsep: ${pt(list.labelsep)};`,
    `  --leftmargin-1: ${pt(list.leftmargini)};`,
    `  --leftmargin-2: ${pt(2.2 * em)};`,
    `  --leftmargin-3: ${pt(1.87 * em)};`,
    `  --leftmargin-4: ${pt(1.7 * em)};`,
    `  --displayskip: ${pt(ABOVE_DISPLAY[g.options.size])};`,
    // Floats and tables (size1x.clo \intextsep; article.cls).
    `  --intextsep: ${pt(g.options.size === 12 ? 14 : 12)};`,
    // TeX's em in the normal size's bold and italic fonts (\fontdimen6 of
    // cmbx10/cmbx12 and cmti10/cmti12; 11pt uses the 10pt designs scaled).
    `  --quad-bf: ${g.options.size === 12 ? 1.125 : 1.15};`,
    `  --quad-it: ${g.options.size === 12 ? 1 : 1.0222};`,
    `  --abovecaptionskip: ${pt(10)};`,
    // latex.ltx \smallskipamount / \medskipamount (listings' caption skips
    // and aboveskip/belowskip).
    `  --smallskip: ${pt(3)};`,
    `  --medskip: ${pt(6)};`,
    `  --tabcolsep: ${pt(6)};`,
    `  --arrayrulewidth: ${pt(0.4)};`,
    // float.sty \\fs@ruled (algorithm.sty's style): \\hrule height.8pt above,
    // \\kern2pt around the caption rule, \\hrule (0.4pt) below; latex.ltx
    // \\lineskip, the interline glue before a float.sty [H] box.
    `  --ruled-top: ${pt(0.8)};`,
    `  --ruled-kern: ${pt(2)};`,
    `  --hrule: ${pt(0.4)};`,
    `  --lineskip: ${pt(1)};`,
    `  --doublerulesep: ${pt(2)};`,
    // \jot (latex.ltx): extra space between amsmath display rows.
    `  --jot: ${pt(3)};`,
    `  --footnotesep: ${pt(g.footnotesep)};`,
    `  --em-normal: ${pt(em)};`,
  ].join('\n');

  const folio =
    g.folio === false
      ? ''
      : `  @bottom-center {
    content: counter(page);
    vertical-align: top;
    padding-top: ${pt(g.footskip - footBaselineInLine)};
    font-family: var(--rm-family), serif;
    font-size: ${pt(g.fontSize)};
    line-height: ${pt(g.baselineskip)};
  }
`;

  return `:root {\n${vars}\n}
@page {
  size: ${pt(g.paperWidth)} ${pt(g.paperHeight)};
  margin: ${pt(g.textTop)} ${pt(right)} ${pt(bottom)} ${pt(g.textLeft)};
${folio}}`;
}

/**
 * The page as it is printed. The last line of a column needs its line box's
 * space below the baseline too, or it goes to the next column, where TeX has
 * room for it: two-column pages are that much taller, and what is in their
 * foot stays where it was. So are double-spaced pages, which would lose a
 * line each: and their text starts higher, so that the first line of every
 * page, not only the first, is \topskip down.
 */
export function printedPage(g: ArticleGeometry): ArticleGeometry {
  const doubleSpaced = g.baselineskip >= 1.5 * g.fontSize;
  if (g.columnSep === undefined && !doubleSpaced) return g;
  const above = doubleSpaced ? g.baselineskip - g.topskip : 0;
  const below = (g.baselineskip - g.fontSize) / 2 + FONT_DESCENT * g.fontSize;
  const more = below + 0.3;
  return {
    ...g,
    topskip: g.topskip + above,
    textTop: g.textTop - above,
    headsep: g.headsep - above,
    textHeight: g.textHeight + above + more,
    footskip: g.footskip - more,
  };
}

/** Stamp printed on preprints (see Workspace.preprintOf). */
export interface PreprintStampInput {
  version: string;
  /** ms since the epoch */
  date: number;
  sha256: string;
  /** Heads the stamp instead of "Preprint" (e.g. "Submitted"). */
  label?: string;
  /** On a second line: its DOI, and when it was timestamped (ADR 0060). */
  doi?: string;
  timestampedAt?: number;
}

/**
 * Fonts the preprint stamp uses that the text may not: a margin box or a
 * generated watermark doesn't make Chromium fetch a font, and with
 * font-display: block an unfetched one prints blank. Load these first.
 */
export const PREPRINT_FONTS = ["8pt 'LM Mono 10'", "72pt 'LM Roman 17'"];

/** A CSS string literal; quotes, backslashes and newlines escaped. */
export const cssString = (s: string) =>
  `"${s.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\A ')}"`;

/**
 * Footer stamp for preprints: version and date bottom-left, short SHA-256
 * bottom-right, on the page number's baseline in \footnotesize, with the
 * DOI and the timestamp under them when there are any. App-level
 * only; the document's LaTeX is not changed (AGENTS.md §14 rule).
 */
export function preprintCss(
  stamp: PreprintStampInput,
  g: ArticleGeometry
): string {
  const { fontSize, baselineskip } = g.sizes.footnotesize;
  // Same baseline as the page number: \footskip below the text block.
  const baselineInLine = (baselineskip - fontSize) / 2 + FONT_ASCENT * fontSize;
  const box = (content: string, family: string) => `
    content: ${cssString(content)};
    vertical-align: top;
    padding-top: ${pt(g.footskip - baselineInLine)};
    font-family: ${family};
    font-size: ${pt(fontSize)};
    line-height: ${pt(baselineskip)};
    white-space: pre;`;
  const doi = stamp.doi ? `\nhttps://doi.org/${stamp.doi}` : '';
  const signed = stamp.timestampedAt
    ? `\nTimestamped ${new Date(stamp.timestampedAt).toISOString().slice(0, 16).replace('T', ' ')} UTC`
    : '';
  const left = `${stampHeading(stamp.label)} · v${stamp.version} · ${formatToday(new Date(stamp.date))}${doi}`;
  const right = `SHA-256 ${stamp.sha256.slice(0, 16)}${signed}`;
  // Watermark: the heading in capitals across the text block at 45°, pale
  // enough to read through. A fixed box repeats on every page in
  // Chromium's print engine. Caps average under 0.75em in LM Roman, so the
  // size keeps the word within 80% of the block's 45° diagonal, at most
  // 72pt. It stays real text, like arXiv's margin stamp.
  const mark = stampHeading(stamp.label).toUpperCase();
  const diagonal = toBp(g.textWidth) * Math.SQRT2;
  const markSize = Math.min(72, (0.8 * diagonal) / (0.75 * mark.length));
  // A published version is the final text: it gets no watermark, only the
  // footer stamp.
  const watermark =
    stampHeading(stamp.label) === 'Published'
      ? ''
      : `@media print {
  body::after {
    content: ${cssString(mark)};
    position: fixed;
    inset: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    transform: rotate(-45deg);
    font-family: 'LM Roman 17', var(--rm-family), serif;
    font-size: ${markSize.toFixed(2)}pt;
    line-height: 1;
    letter-spacing: 0.05em;
    white-space: nowrap;
    color: rgb(0 0 0 / 0.15);
    pointer-events: none;
    user-select: none;
  }
}
`;
  return `${watermark}@page {
  @bottom-left {${box(left, 'var(--rm-family), serif')}
    text-align: left;
  }
  @bottom-right {${box(right, "'LM Mono 10', monospace")}
    text-align: right;
  }
}`;
}

/**
 * elsarticle's first-page style (\ps@pprintTitle): no page number, and
 * \footnotesize\itshape "Preprint submitted to …" at the left with the date
 * at the right, in the footer, on the page number's baseline.
 */
export function firstPageFooterCss(
  footer: { left: string; right: string },
  g: ArticleGeometry
): string {
  const { fontSize, baselineskip } = g.sizes.footnotesize;
  const baselineInLine = (baselineskip - fontSize) / 2 + FONT_ASCENT * fontSize;
  const box = (content: string) => `
    content: ${cssString(content)};
    vertical-align: top;
    padding-top: ${pt(g.footskip - baselineInLine)};
    font-family: 'LM Roman 10', serif; /* \footnotesize: the 10pt design */
    font-style: italic;
    font-size: ${pt(fontSize)};
    line-height: ${pt(baselineskip)};
    white-space: nowrap;`;
  return `@page :first {
  @bottom-center {
    content: none;
  }
  @bottom-left {${box(footer.left)}
    text-align: left;
  }
  @bottom-right {${box(footer.right)}
    text-align: right;
  }
}`;
}
