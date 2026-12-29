import type { ArticleGeometry, SizeName } from '../latex/classes/article.ts';
import { toBp } from '../latex/classes/article.ts';
import { FONT_ASCENT, cssString } from './document-css.ts';

/**
 * Text a class puts in the margins of printed pages (running heads, a
 * footer on the first page) as CSS page-margin boxes (ADR 0073). The
 * first page takes only what is on 'first'.
 */
export interface PageText {
  on: 'first' | 'left' | 'right' | 'all';
  slot:
    | 'top-left'
    | 'top-center'
    | 'top-right'
    | 'bottom-left'
    | 'bottom-center'
    | 'bottom-right';
  text?: string;
  /** The page number, after any text. */
  folio?: boolean;
  /** In TeX points; margin boxes share the width out by themselves else. */
  width?: number;
  align?: 'left' | 'center' | 'right';
  size: SizeName;
  /** Its baseline: \headsep above the text block, or \footskip below it. */
  baseline: 'head' | 'foot';
  italic?: boolean;
  bold?: boolean;
  /** A 1pt rule between a running head and the text. */
  rule?: boolean;
  /** In acmart's sans serif, Linux Biolinum. */
  sans?: boolean;
}

const pt = (texPt: number) => `${Math.round(toBp(texPt) * 10000) / 10000}pt`;

export function pageTextCss(texts: PageText[], g: ArticleGeometry): string {
  const box = (t: PageText) => {
    const { fontSize, baselineskip } = g.sizes[t.size];
    const above = (baselineskip - fontSize) / 2 + FONT_ASCENT * fontSize;
    const under = g.headsep - (baselineskip - above);
    const place = t.rule
      ? `vertical-align: bottom; padding-bottom: 1pt; border-bottom: 1pt solid; margin-bottom: ${pt(under - 2)};`
      : t.baseline === 'head'
        ? `vertical-align: bottom; padding-bottom: ${pt(under)};`
        : `vertical-align: top; padding-top: ${pt(g.footskip - above)};`;
    const content = [
      ...(t.text ? [cssString(t.text)] : []),
      ...(t.folio ? ['counter(page)'] : []),
    ];
    return `  @${t.slot} {
    content: ${content.join(' ') || '""'};
    ${place}
    font-family: ${t.sans ? "'Biolinum', sans-serif" : 'var(--rm-family), serif'};${t.italic ? '\n    font-style: italic;' : ''}${t.bold ? '\n    font-weight: bold;' : ''}
    font-size: ${pt(fontSize)};
    line-height: ${pt(baselineskip)};
    white-space: nowrap;${t.width === undefined ? '' : `\n    width: ${pt(t.width)};`}
    text-align: ${t.align ?? t.slot.replace(/^(top|bottom)-/, '')};
  }`;
  };
  const rules: string[] = [];
  for (const on of ['all', 'left', 'right', 'first'] as const) {
    const boxes = texts.filter((t) => t.on === on).map(box);
    // The first page is a right page: take that one's texts off it.
    if (on === 'first')
      for (const slot of new Set(
        texts.filter((t) => t.on !== 'first').map((t) => t.slot)
      ))
        if (!texts.some((t) => t.on === 'first' && t.slot === slot))
          boxes.push(`  @${slot} {\n    content: none;\n  }`);
    if (boxes.length)
      rules.push(
        `@page${on === 'all' ? '' : ` :${on}`} {\n${boxes.join('\n')}\n}`
      );
  }
  return rules.join('\n');
}
