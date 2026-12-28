/**
 * The renderer's tree (src/render) → Word paragraphs and tables (ADR 0038).
 * The renderer has already numbered, cited and resolved everything, so this
 * only says how each of its elements is written in Word. Pure.
 */
import { toBp } from '../latex/classes/article.ts';
import type { ArticleGeometry, SizeName } from '../latex/classes/article.ts';
import type { Range } from '../latex/source.ts';
import type { HChild, HElement } from '../render/hnode.ts';
import { TEXT, joinText, replaceIn, textOf } from '../render/sources.ts';
import {
  BREAK,
  TAB,
  blocksXml,
  border,
  paragraph,
  run,
  text,
} from './blocks.ts';
import type { Align, Block, Para, RunProps, Side } from './blocks.ts';
import { tableGrid } from './grid.ts';
import type { Grid, GridCell, Rule } from './grid.ts';
import { oMath } from './omml.ts';
import { escapeXml, x } from './xml.ts';

/** TeX points → twips. */
export const twips = (pt: number) => Math.round(toBp(pt) * 20);
/** TeX points → Word's half-points. */
export const halfPoints = (pt: number) => Math.round(toBp(pt) * 2);
const EMU_PER_PT = 12700;

/** The numbering definitions in numbering.xml. */
export const BULLETS = 1;
/** \labelitemi … \labelitemiv, as the renderer writes them. */
export const BULLET_LABELS = ['•', '–', '∗', '·'];

export const LIST_INDENT = 540;
export const LIST_LABEL = 400;
const CELL_MARGIN = 108;
const NUMBER_WIDTH = 700;

interface Ctx {
  props: RunProps;
  align?: Align;
  left: number;
  right: number;
  /** The style for body paragraphs here, when not the usual pair. */
  style?: string;
  depth: { itemize: number; enumerate: number };
}

const isEl = (c: HChild): c is HElement =>
  typeof c !== 'string' && c.tag !== TEXT;
const classesOf = (el: HElement) =>
  (el.attrs.class ?? '').split(' ').filter(Boolean);
const elements = (el: HElement) => el.children.filter(isEl);
const plain = (c: HChild): string =>
  textOf(c) ?? (c as HElement).children.map(plain).join('');

/** Everything in `xml` that doesn't say where it came from came from `r`. */
const claimed = (xml: string, r: Range | undefined) =>
  r ? xml.replace(/<(w:r|m:oMath)>/g, `<$1 src="${r.start}-${r.end}">`) : xml;
const styleValue = (el: HElement, name: string) =>
  parseFloat(
    new RegExp(`(?:^|; )${name}: (-?[\\d.]+)`).exec(
      el.attrs.style ?? ''
    )?.[1] ?? '0'
  );

/** Everything inside `el`, depth first. */
function* walk(el: HElement): Generator<HElement> {
  for (const c of elements(el)) {
    yield c;
    yield* walk(c);
  }
}

/** A display's cell as Word maths. */
const mathOf = (cell: HElement) => {
  const [math] = elements(cell);
  return claimed(oMath(math), math.range);
};

const isMark = (el: HElement) =>
  el.tag === 'sup' && classesOf(el).includes('footnote-mark');

const ALIGNMENTS: Record<string, Align> = {
  centering: 'center',
  center: 'center',
  raggedright: 'left',
  flushleft: 'left',
  raggedleft: 'right',
  flushright: 'right',
};

/** listings' frames (the class the renderer gives them). */
const FRAMES: Record<string, Side[]> = {
  'frame-single': ['top', 'bottom', 'left', 'right'],
  'frame-lines': ['top', 'bottom'],
  'frame-topline': ['top'],
  'frame-bottomline': ['bottom'],
  'frame-leftline': ['left'],
};

/** The box a listing's unit of code takes in flexible columns, in em. */
const FLEXIBLE_UNIT = 0.4725;

export class Writer {
  geometry: ArticleGeometry;
  /** The file for each image the renderer placed, by its src. */
  imageId: (src: string) => string | null;
  /** The w:footnote elements. */
  footnotes: string[] = [];
  /** Word's own footnote numbers start here. */
  footnoteStart = 1;
  /** One w:num per enumerate, so each starts at 1. */
  enumerates: number[] = [];
  private notes = new Map<HElement, HElement>();
  private unreferenced: HElement[] = [];
  private nextNumber = 1;
  private inNote = false;
  private pictures = 0;
  private pageBreak = false;
  /** The last character written was a space, so another one is dropped. */
  private spaced = true;

  constructor(
    geometry: ArticleGeometry,
    imageId: (src: string) => string | null
  ) {
    this.geometry = geometry;
    this.imageId = imageId;
  }

  /** The body's XML, without its section properties. */
  document(article: HElement): string {
    const isNotes = (el: HElement) => classesOf(el).includes('footnotes');
    const body = elements(article).filter((el) => !isNotes(el));
    this.matchNotes(body, elements(article).filter(isNotes).flatMap(elements));
    const ctx: Ctx = {
      props: {},
      left: 0,
      right: 0,
      depth: { itemize: 0, enumerate: 0 },
    };
    const blocks = this.blocks(body, ctx);
    blocks.push(...this.looseNotes(ctx));
    return blocksXml(blocks);
  }

  /** Pair each mark in the text with its note at the document's end. */
  private matchNotes(body: HElement[], notes: HElement[]) {
    const left = [...notes];
    const markOf = (note: HElement) => {
      const [mark] = elements(note);
      return mark && isMark(mark) ? plain(mark) : null;
    };
    let first = '';
    for (const el of body.flatMap((b) => [b, ...walk(b)])) {
      if (!isMark(el)) continue;
      const i = left.findIndex((n) => markOf(n) === plain(el));
      if (i < 0) continue;
      first ||= plain(el);
      this.notes.set(el, left[i]);
      left.splice(i, 1);
    }
    // elsarticle's \fntext notes, on the title page, use the first numbers.
    if (left.some((n) => markOf(n) === String(Number(first) - 1)))
      this.footnoteStart = Number(first);
    this.nextNumber = this.footnoteStart;
    this.unreferenced = left;
  }

  /** Notes no mark in the text refers to: elsarticle's title-page notes. */
  private looseNotes(ctx: Ctx): Para[] {
    const notes = this.unreferenced;
    this.unreferenced = [];
    return notes.map((n) => this.para('TitleNote', n.children, ctx));
  }

  // ---------------------------------------------------------------- blocks

  blocks(els: HElement[], ctx: Ctx): Block[] {
    const out: Block[] = [];
    for (const el of els) {
      const made = this.block(el, ctx);
      if (this.pageBreak && made.length) {
        this.pageBreak = false;
        // A table can't break the page itself.
        if (made[0].kind === 'tbl')
          made.unshift(paragraph('BodyTextFirst', ''));
        (made[0] as Para).pageBreakBefore = true;
      }
      out.push(...made);
    }
    return out;
  }

  /** A paragraph of inline content, with the context's indents. */
  para(style: string, children: HChild[], ctx: Ctx): Para {
    this.spaced = true;
    const p = paragraph(style, this.inline(children, ctx.props));
    if (ctx.left) p.left = ctx.left;
    if (ctx.right) p.right = ctx.right;
    if (ctx.align) {
      p.align = ctx.align;
      if (ctx.align !== 'left') p.firstLine = 0;
    }
    return p;
  }

  block(el: HElement, ctx: Ctx): Block[] {
    const { range } = el;
    if (!range) return this.blockOf(el, ctx);
    return this.blockOf(el, ctx).map((b) =>
      b.kind === 'p'
        ? { ...b, content: claimed(b.content, range) }
        : { ...b, xml: claimed(b.xml, range) }
    );
  }

  private blockOf(el: HElement, ctx: Ctx): Block[] {
    const cls = classesOf(el);
    const has = (c: string) => cls.includes(c);
    switch (el.tag) {
      case 'h2':
      case 'h3':
      case 'h4':
        return [this.para(`Heading${Number(el.tag[1]) - 1}`, el.children, ctx)];
      case 'ul':
      case 'ol':
        return has('thebibliography')
          ? this.bibliography(el, ctx)
          : this.list(el, ctx);
      case 'pre':
        return [this.verbatim(el, ctx)];
      case 'hr':
        return [{ ...paragraph('Rule', ''), borders: ['bottom'] }];
      case 'blockquote':
        return this.blocks(elements(el), {
          ...ctx,
          left: ctx.left + LIST_INDENT,
          right: ctx.right + LIST_INDENT,
        });
      case 'header':
        return has('maketitle')
          ? this.titleBlock(el, ctx)
          : [...this.blocks(elements(el), ctx), ...this.looseNotes(ctx)];
      case 'p':
        return [this.textParagraph(el, ctx)];
    }
    if (has('pagebreak')) {
      this.pageBreak = true;
      return [];
    }
    if (has('math-display')) return this.display(el, ctx);
    if (has('tabular')) return this.tabular(el, ctx);
    if (has('float')) return this.float(el, ctx);
    if (has('algorithmic')) return this.algorithmic(el, ctx);
    if (has('lst-code')) return this.listing(el, ctx);
    if (has('toc')) return this.contents(el, ctx);
    if (has('els-title')) return [this.para('Title', el.children, ctx)];
    if (has('els-authors')) return [this.para('Author', el.children, ctx)];
    if (has('els-addresses'))
      return elements(el).map((p) => this.para('Address', p.children, ctx));
    if (has('abstract-title'))
      return [this.para('AbstractHeading', el.children, ctx)];
    if (has('abstract-body'))
      return this.blocks(elements(el), { ...ctx, style: 'Abstract' });
    const align = cls.map((c) => ALIGNMENTS[c]).find(Boolean);
    return this.blocks(elements(el), {
      ...ctx,
      ...(align ? { align } : {}),
      props: this.styled(cls, ctx.props),
    });
  }

  private textParagraph(el: HElement, ctx: Ctx): Para {
    const cls = classesOf(el);
    if (cls.includes('caption')) return this.caption(el, ctx);
    if (cls.includes('els-abstract-title'))
      return {
        ...this.para('AbstractHeading', el.children, ctx),
        align: 'left',
      };
    const unindented = cls.some((c) =>
      ['noindent', 'runin', 'els-keywords'].includes(c)
    );
    return this.para(
      ctx.style ?? (unindented ? 'BodyTextFirst' : 'BodyText'),
      el.children,
      ctx
    );
  }

  private caption(el: HElement, ctx: Ctx): Para {
    const p = this.para('Caption', el.children, { ...ctx, align: undefined });
    if (classesOf(el).includes('alg-caption'))
      return { ...p, align: 'left', borders: ['top', 'bottom'] };
    // \@makecaption: centred when it fits on one line, else a paragraph.
    const fits =
      plain(el).length * this.geometry.em * 0.48 < this.geometry.textWidth;
    return { ...p, align: fits ? 'center' : 'both' };
  }

  private titleBlock(el: HElement, ctx: Ctx): Block[] {
    return elements(el).flatMap((part) => {
      const [cls] = classesOf(part);
      if (cls === 'authors')
        return elements(part).map((a) => this.para('Author', a.children, ctx));
      return [
        this.para(cls === 'title' ? 'Title' : 'Date', part.children, ctx),
      ];
    });
  }

  /** Shown where it is written; its parts stay on one page. */
  private float(el: HElement, ctx: Ctx): Block[] {
    const blocks = this.blocks(elements(el), ctx);
    const paras = blocks.filter((b): b is Para => b.kind === 'p');
    for (const b of blocks.slice(0, -1)) if (b.kind === 'p') b.keepNext = true;
    // float.sty's ruled style: a rule below the body, as wide as the text.
    if (classesOf(el).includes('algorithm') && paras.length > 1) {
      paras.at(-1)!.keepNext = true;
      blocks.push({ ...paragraph('Rule', ''), borders: ['top'], before: 0 });
    }
    const last = blocks.at(-1);
    if (last?.kind === 'p') last.after = 240;
    if (blocks[0]?.kind === 'p') blocks[0].before = 240;
    return blocks;
  }

  private verbatim(el: HElement, ctx: Ctx): Para {
    const p = this.para('Code', [], ctx);
    const lines = el.children.reduce(joinText, '');
    return {
      ...p,
      content: run(mapped(replaceIn(lines, /^\n|\n$/g, '')), ctx.props),
    };
  }

  private list(el: HElement, ctx: Ctx): Block[] {
    const kind = classesOf(el)[0];
    const depth = { ...ctx.depth };
    if (kind === 'itemize' || kind === 'enumerate') depth[kind]++;
    const level = Math.min(
      kind === 'itemize' ? depth.itemize : depth.enumerate,
      4
    );
    const inner: Ctx = {
      ...ctx,
      depth,
      style: 'ListParagraph',
      left: ctx.left + LIST_INDENT,
    };
    let id = BULLETS;
    if (kind === 'enumerate') {
      id = BULLETS + 1 + this.enumerates.length;
      this.enumerates.push(level - 1);
    }
    let count = 0;
    return elements(el).flatMap((li) => {
      const [first, ...rest] = elements(li);
      const [label, ...content] = first.children;
      const name = plain(label);
      const automatic =
        kind === 'itemize'
          ? name === BULLET_LABELS[level - 1]
          : kind === 'enumerate' && isNumber(name, level, count + 1);
      if (automatic) count++;
      this.spaced = true;
      const typed = automatic
        ? ''
        : kind === 'description'
          ? this.inline([label], { ...ctx.props, bold: true }) +
            run(text('\u2003'))
          : this.inline([label], ctx.props) + run(TAB);
      const p = this.para('ListParagraph', content, inner);
      p.content = typed + p.content;
      p.firstLine = kind === 'description' ? -LIST_INDENT : -LIST_LABEL;
      if (automatic) p.num = { id, level: level - 1 };
      return [p, ...this.blocks(rest, inner)];
    });
  }

  private bibliography(el: HElement, ctx: Ctx): Block[] {
    return elements(el).flatMap((li) =>
      elements(li).map((p) => {
        const [first, ...rest] = p.children;
        const label =
          first && isEl(first) && classesOf(first).includes('item-label')
            ? first
            : null;
        const out = this.para('Bibliography', label ? rest : p.children, ctx);
        if (label)
          out.content = run(text(plain(label)) + TAB, ctx.props) + out.content;
        return out;
      })
    );
  }

  /**
   * \tableofcontents as Word's own TOC field, holding the entries we know.
   * Word fills in the page numbers when the field is updated.
   */
  private contents(el: HElement, ctx: Ctx): Block[] {
    const field = (type: string) =>
      run(x('w:fldChar', { 'w:fldCharType': type }));
    const entries = elements(el).map((p) => {
      const level =
        1 +
        ['toc-section', 'toc-subsection', 'toc-subsubsection'].indexOf(
          classesOf(p)[0]
        );
      const parts = p.children.filter(
        (c) =>
          !isEl(c) ||
          !(
            isMark(c) ||
            classesOf(c).some((k) =>
              ['toc-num', 'toc-leaders', 'toc-page'].includes(k)
            )
          )
      );
      const num = elements(p).find((c) => classesOf(c).includes('toc-num'));
      const out = this.para(`TOC${level}`, parts, ctx);
      out.content = run(text(num ? plain(num) : '') + TAB) + out.content;
      return out;
    });
    if (!entries.length) return [];
    const instruction = run(
      x(
        'w:instrText',
        { 'xml:space': 'preserve' },
        escapeXml(' TOC \\o "1-3" \\h \\z \\u ')
      )
    );
    entries[0].content =
      field('begin') + instruction + field('separate') + entries[0].content;
    entries.at(-1)!.content += field('end');
    return entries;
  }

  // ------------------------------------------------------- code, algorithms

  private listing(el: HElement, ctx: Ctx): Block[] {
    const props = this.styled(classesOf(el), ctx.props);
    const units = [...walk(el)].filter((u) => classesOf(u).includes('lst-u'));
    // Fixed columns: every character's box has the same width.
    const column = units.length
      ? styleValue(units[0], 'width') / [...plain(units[0])].length
      : null;
    const rows = elements(el);
    const numbers = rows
      .flatMap(elements)
      .filter((c) => classesOf(c).includes('lst-num'));
    const onRight = numbers.some((c) => classesOf(c).includes('right'));
    const frame = classesOf(el).flatMap((c) => FRAMES[c] ?? []);
    return rows.map((line, i) => {
      let left = '';
      let right = '';
      let code = '';
      for (const c of line.children) {
        const cls = isEl(c) ? classesOf(c) : [];
        if (isEl(c) && cls.includes('lst-num')) {
          const n = run(text(plain(c)), this.styled(cls, props));
          if (cls.includes('right')) right = run(TAB) + n;
          else left = n;
        } else code += this.code([c], props, column, code === '');
      }
      const p = this.para('Code', [], ctx);
      p.content =
        (numbers.length && !onRight ? left + run(TAB) : '') + code + right;
      p.after = i === rows.length - 1 ? 120 : 0;
      p.before = i === 0 ? 120 : 0;
      p.tabs = !numbers.length
        ? []
        : onRight
          ? [{ at: this.width(ctx), align: 'right' }]
          : [{ at: 440, align: 'left' }];
      // Word draws borders alike in a row of paragraphs as one frame.
      p.borders = frame;
      return p;
    });
  }

  /** Code: spaces are kept, and the renderer's space boxes counted. */
  private code(
    nodes: HChild[],
    props: RunProps,
    column: number | null,
    start: boolean
  ): string {
    return nodes
      .map((n) => {
        if (!isEl(n)) return run(mapped(n), props);
        const cls = classesOf(n);
        if (cls.includes('lst-vs')) return run(text('␣'), props);
        if (cls.includes('lst-sp')) {
          const width = styleValue(n, 'width');
          const count = column
            ? Math.round(width / column)
            : start
              ? Math.round(width / FLEXIBLE_UNIT)
              : // Between words most of these only even out the columns.
                Math.floor(width / FLEXIBLE_UNIT + 0.1);
          return count > 0 ? run(text(' '.repeat(count)), props) : '';
        }
        const inner = this.styled(cls, props);
        return elements(n).length
          ? // One run for the word, not one per letter.
            run(
              text(
                n.children
                  .map((c) =>
                    isEl(c) &&
                    [c, ...walk(c)].some((e) => classesOf(e).includes('lst-vs'))
                      ? '␣'
                      : plain(c)
                  )
                  .join('')
              ),
              inner
            )
          : run(text(plain(n)), inner);
      })
      .join('');
  }

  private algorithmic(el: HElement, ctx: Ctx): Block[] {
    const numbered = classesOf(el).includes('numbered');
    return elements(el).map((line) => {
      this.spaced = true;
      let label = '';
      let number = '';
      let body = '';
      let comment = '';
      for (const part of elements(line)) {
        const cls = classesOf(part);
        if (cls.includes('alg-num')) number = this.inline([part], ctx.props);
        else if (cls.includes('alg-label')) {
          label = this.inline([part], ctx.props) + run(text(' '));
          this.spaced = true;
        } else if (cls.includes('alg-comment'))
          comment = run(TAB) + this.inline(part.children, ctx.props);
        else body = this.inline(part.children, ctx.props);
      }
      const p = this.para('Algorithm', [], ctx);
      p.content = label + (number ? number + run(TAB) : '') + body + comment;
      // \algorithmicindent is 1.5em a level, after a label of 1.2em.
      p.left =
        ctx.left +
        (numbered ? 440 : 200) +
        styleValue(line, '--alg-depth') * 300;
      p.firstLine = number ? -p.left : label ? -(p.left - ctx.left) : 0;
      p.tabs = [{ at: this.width(ctx), align: 'right' }];
      return p;
    });
  }

  // ----------------------------------------------------------------- maths

  /** The width of the text here, in twips. */
  private width(ctx: Ctx): number {
    return twips(this.geometry.textWidth) - ctx.left - ctx.right;
  }

  private display(el: HElement, ctx: Ctx): Block[] {
    const rows = elements(el).map((r) => {
      const cells = elements(r).filter((c) =>
        classesOf(c).includes('math-cell')
      );
      const number = elements(r).find((c) => classesOf(c).includes('eqno'));
      return { cells, number: number ? plain(number) : '' };
    });
    if (rows.some((r) => r.number || r.cells.length > 1))
      return [this.equationTable(rows, ctx)];
    const equation = (content: string, align?: Align): Para => ({
      ...this.para('Equation', [], { ...ctx, align: undefined }),
      content: mathParagraph(content, align),
    });
    return rows.map((r) => equation(mathOf(r.cells[0]), cellAlign(r.cells[0])));
  }

  /**
   * Word has no \begin{equation}: its way of numbering a displayed equation
   * is a table without borders, the number in the last column. align's
   * cells are columns of it, so they line up from row to row.
   */
  private equationTable(
    rows: { cells: HElement[]; number: string }[],
    ctx: Ctx
  ): Block {
    const total = this.width(ctx);
    const cols = Math.max(...rows.map((r) => r.cells.length));
    const em = twips(this.geometry.em);
    let widths: number[];
    if (cols === 1) widths = [NUMBER_WIDTH, total - 2 * NUMBER_WIDTH];
    else {
      const need = Array.from({ length: cols }, (_, i) =>
        Math.max(
          ...rows.map((r) =>
            r.cells[i] ? (plain(r.cells[i]).length * 0.7 + 1) * em : 0
          )
        )
      );
      const sum = need.reduce((a, b) => a + b, 0);
      const space = total - NUMBER_WIDTH;
      const scale = Math.min(1, space / sum);
      // What is left over centres the whole.
      const slack = Math.max(0, space - sum);
      widths = need.map((w, i) =>
        Math.round(
          w * scale +
            (i === 0 ? slack / 2 + NUMBER_WIDTH / 2 : 0) +
            (i === cols - 1 ? slack / 2 - NUMBER_WIDTH / 2 : 0)
        )
      );
    }
    widths.push(total - widths.reduce((a, b) => a + b, 0));
    const cell = (content: string, i: number, align?: Align) =>
      x(
        'w:tc',
        {},
        x(
          'w:tcPr',
          {},
          x('w:tcW', { 'w:w': widths[i], 'w:type': 'dxa' }),
          x('w:vAlign', { 'w:val': 'center' })
        ),
        blocksXml([
          { ...paragraph('Equation', content), ...(align ? { align } : {}) },
        ])
      );
    const trs = rows.map((r) => {
      const maths = Array.from({ length: cols }, (_, i) => {
        const c = r.cells[i];
        const align: Align =
          cols === 1
            ? (c && cellAlign(c)) || 'center'
            : i % 2
              ? 'left'
              : 'right';
        return cell(
          c ? mathParagraph(mathOf(c), align) : '',
          cols === 1 ? 1 : i
        );
      });
      return x(
        'w:tr',
        {},
        x('w:trPr', {}, x('w:cantSplit')),
        cols === 1 ? cell('', 0) : '',
        ...maths,
        cell(r.number ? run(text(r.number)) : '', widths.length - 1, 'right')
      );
    });
    return {
      kind: 'tbl',
      xml: x(
        'w:tbl',
        {},
        tableProps({ width: total, indent: ctx.left, margin: 0, fixed: true }),
        gridXml(widths),
        ...trs
      ),
    };
  }

  // ---------------------------------------------------------------- tables

  private tabular(el: HElement, ctx: Ctx): Block[] {
    const grid = tableGrid(elements(el)[0]);
    if (!grid.rows.length) return [];
    const widths = this.columnWidths(grid, ctx);
    const rows = grid.rows.map((row) => {
      const cells = row.map((cell) => this.cell(cell, widths, ctx));
      const used = row.reduce((n, c) => Math.max(n, c.col + c.span), 0);
      const missing = widths.length - used;
      return x(
        'w:tr',
        {},
        x(
          'w:trPr',
          {},
          missing > 0 ? x('w:gridAfter', { 'w:val': missing }) : '',
          x('w:cantSplit')
        ),
        ...cells
      );
    });
    return [
      {
        kind: 'tbl',
        apart: true,
        xml: x(
          'w:tbl',
          {},
          tableProps({
            width: widths.reduce((a, b) => a + b, 0),
            indent: ctx.left,
            margin: CELL_MARGIN,
            align: ctx.align,
          }),
          gridXml(widths),
          ...rows
        ),
      },
    ];
  }

  /**
   * Word wants a width for each column. p{…} has one; the others get room
   * for their longest cell, all scaled down if the text is too narrow.
   */
  private columnWidths(grid: Grid, ctx: Ctx): number[] {
    const em = (ctx.props.size ?? halfPoints(this.geometry.fontSize)) * 10;
    const widths = grid.columns.map((c, i) => {
      if (c.width !== undefined) return c.width * 20 + 2 * CELL_MARGIN;
      const longest = Math.max(
        1,
        ...grid.rows
          .flat()
          .filter((cell) => cell.col === i && cell.span === 1)
          .map((cell) => this.contentWidth(cell.children, em))
      );
      return longest + 2 * CELL_MARGIN;
    });
    for (const cell of grid.rows.flat()) {
      if (cell.span === 1) continue;
      const covered = widths.slice(cell.col, cell.col + cell.span);
      const short =
        this.contentWidth(cell.children, em) +
        2 * CELL_MARGIN -
        covered.reduce((a, b) => a + b, 0);
      if (short > 0)
        for (let i = 0; i < covered.length; i++)
          widths[cell.col + i] += short / covered.length;
    }
    const scale = Math.min(
      1,
      this.width(ctx) / widths.reduce((a, b) => a + b, 0)
    );
    return widths.map((w) => Math.round(w * scale));
  }

  private contentWidth(children: HChild[], em: number): number {
    const images = children
      .filter(isEl)
      .flatMap((c) => [c, ...walk(c)])
      .filter((c) => classesOf(c).includes('graphic'))
      .map((c) => styleValue(c, 'width') * 20);
    const chars = children.map(plain).join('').length;
    return Math.max((chars + 1) * em * 0.56, ...images);
  }

  private cell(cell: GridCell, widths: number[], ctx: Ctx): string {
    const RULE_SIZE: Record<Rule, [number, string]> = {
      thin: [4, 'single'],
      thick: [8, 'single'],
      double: [4, 'double'],
    };
    const borders = (['top', 'left', 'bottom', 'right'] as const)
      .filter((s) => cell.borders[s])
      .map((s) => border(s, ...RULE_SIZE[cell.borders[s]!]))
      .join('');
    const p = this.para('TableText', cell.children, {
      ...ctx,
      left: 0,
      right: 0,
      align: cell.align,
    });
    return x(
      'w:tc',
      {},
      x(
        'w:tcPr',
        {},
        x('w:tcW', {
          'w:w': widths
            .slice(cell.col, cell.col + cell.span)
            .reduce((a, b) => a + b, 0),
          'w:type': 'dxa',
        }),
        cell.span > 1 ? x('w:gridSpan', { 'w:val': cell.span }) : '',
        borders && x('w:tcBorders', {}, borders)
      ),
      blocksXml([p])
    );
  }

  // ---------------------------------------------------------------- inline

  /** Run properties inside an element with these classes. */
  private styled(cls: string[], outer: RunProps): RunProps {
    const p = { ...outer };
    for (const c of cls) {
      if (c === 'bf') p.bold = true;
      else if (c === 'md') p.bold = false;
      else if (c === 'it' || c === 'sl') p.italic = true;
      else if (c === 'em') p.italic = !p.italic;
      else if (c === 'up') p.italic = p.smallCaps = false;
      else if (c === 'sc') p.smallCaps = true;
      else if (c === 'tt' || c === 'sf') p.font = c;
      else if (c === 'rm') delete p.font;
      else if (c === 'normalfont') {
        delete p.font;
        p.bold = p.italic = p.smallCaps = false;
      } else if (c.startsWith('size-'))
        p.size = halfPoints(
          this.geometry.sizes[c.slice('size-'.length) as SizeName].fontSize
        );
      else if (c === 'runin-heading' || c === 'unresolved') p.bold = true;
    }
    return p;
  }

  inline(children: HChild[], props: RunProps): string {
    // Strings side by side are one run.
    const merged: HChild[] = [];
    for (const c of children) {
      const last = merged.at(-1);
      if (last !== undefined && textOf(c) !== null && textOf(last) !== null)
        merged[merged.length - 1] = joinText(last, c);
      else merged.push(c);
    }
    return merged.map((c) => this.inlineNode(c, props)).join('');
  }

  private inlineNode(c: HChild, props: RunProps): string {
    if (isEl(c)) return claimed(this.inlineElement(c, props), c.range);
    // As in HTML, spaces meeting across elements are one.
    const t = replaceIn(this.spaced ? replaceIn(c, /^ +/, '') : c, / +/g, ' ');
    const value = textOf(t)!;
    if (!value) return '';
    this.spaced = value.endsWith(' ');
    return run(mapped(t), props);
  }

  private inlineElement(c: HElement, props: RunProps): string {
    const cls = classesOf(c);
    const has = (k: string) => cls.includes(k);
    if (c.tag === 'br') {
      this.spaced = true;
      return run(BREAK, props);
    }
    this.spaced &&= !['math', 'img', 'code'].includes(c.tag);
    switch (c.tag) {
      case 'math':
        return oMath(c);
      case 'img':
        return this.picture(c, 0);
      case 'sup':
        return isMark(c)
          ? this.footnote(c, props)
          : this.inline(c.children, { ...props, superscript: true });
      case 'em':
        return this.inline(c.children, this.styled(['em'], props));
      case 'u':
        return this.inline(c.children, { ...props, underline: true });
      case 'code':
        return run(text(plain(c)), { ...props, font: 'tt' });
    }
    if (has('graphic-box'))
      return this.picture(
        elements(c)[0],
        Number(cls.find((k) => k.startsWith('rot-'))?.slice(4) ?? 0)
      );
    if (has('placeholder')) return this.missing(plain(c));
    if (has('secnum')) {
      this.spaced = true;
      return run(text(plain(c)) + TAB, props);
    }
    if (has('lstinline')) {
      this.spaced = false;
      return this.code(c.children, this.styled(cls, props), null, true);
    }
    if (has('logo-tex') || has('logo-latex')) {
      this.spaced = false;
      return run(text(has('logo-tex') ? 'TeX' : 'LaTeX'), props);
    }
    const inner = this.inline(c.children, this.styled(cls, props));
    if (!has('runin-heading')) return inner;
    // \paragraph: 1em after the heading, and no space of its own.
    this.spaced = true;
    return inner + run(text('\u2003'));
  }

  private missing(name: string): string {
    this.spaced = false;
    return run(text(`[${name}]`), { italic: true });
  }

  private footnote(mark: HElement, props: RunProps): string {
    this.spaced = false;
    const label = plain(mark);
    const note = this.notes.get(mark);
    // Word has no footnotes inside footnotes.
    if (!note || this.inNote)
      return run(text(label), { ...props, superscript: true });
    const automatic = label === String(this.nextNumber);
    if (automatic) this.nextNumber++;
    const id = this.footnotes.length + 1;
    const style = x(
      'w:rPr',
      {},
      x('w:rStyle', { 'w:val': 'FootnoteReference' })
    );
    // Hold the place: notes are numbered in the order they are met.
    this.footnotes.push('');
    this.inNote = true;
    const p = this.para('FootnoteText', note.children.slice(1), {
      props: {},
      left: 0,
      right: 0,
      depth: { itemize: 0, enumerate: 0 },
    });
    this.inNote = false;
    this.spaced = false;
    p.content =
      x('w:r', {}, style, automatic ? x('w:footnoteRef') : text(label)) +
      run(text(' ')) +
      p.content;
    this.footnotes[id - 1] = x('w:footnote', { 'w:id': id }, blocksXml([p]));
    return x(
      'w:r',
      {},
      style,
      x('w:footnoteReference', {
        'w:customMarkFollows': automatic ? undefined : '1',
        'w:id': id,
      }),
      automatic ? '' : text(label)
    );
  }

  /** DrawingML for an image in the line, turned anticlockwise. */
  private picture(img: HElement, turn: number): string {
    const name = img.attrs.alt ?? '';
    const rel = this.imageId(img.attrs.src);
    if (!rel) return this.missing(name);
    this.spaced = false;
    const id = ++this.pictures;
    const size = {
      cx: Math.max(1, Math.round(styleValue(img, 'width') * EMU_PER_PT)),
      cy: Math.max(1, Math.round(styleValue(img, 'height') * EMU_PER_PT)),
    };
    const properties = { id, name: `Picture ${id}`, descr: name };
    const PICTURE = 'http://schemas.openxmlformats.org/drawingml/2006/picture';
    // The box stays unturned; turned a quarter, the picture reaches beyond
    // it above and below (or at the sides), which effectExtent makes room for.
    const over = turn % 180 ? Math.round((size.cx - size.cy) / 2) : 0;
    return run(
      x(
        'w:drawing',
        {},
        x(
          'wp:inline',
          { distT: 0, distB: 0, distL: 0, distR: 0 },
          x('wp:extent', size),
          x('wp:effectExtent', {
            l: Math.max(0, -over),
            t: Math.max(0, over),
            r: Math.max(0, -over),
            b: Math.max(0, over),
          }),
          x('wp:docPr', properties),
          x(
            'wp:cNvGraphicFramePr',
            {},
            x('a:graphicFrameLocks', { noChangeAspect: 1 })
          ),
          x(
            'a:graphic',
            {},
            x(
              'a:graphicData',
              { uri: PICTURE },
              x(
                'pic:pic',
                {},
                x(
                  'pic:nvPicPr',
                  {},
                  x('pic:cNvPr', properties),
                  x('pic:cNvPicPr')
                ),
                x(
                  'pic:blipFill',
                  {},
                  x('a:blip', { 'r:embed': rel }),
                  x('a:stretch', {}, x('a:fillRect'))
                ),
                x(
                  'pic:spPr',
                  {},
                  x(
                    'a:xfrm',
                    { rot: turn ? (360 - turn) * 60000 : undefined },
                    x('a:off', { x: 0, y: 0 }),
                    x('a:ext', size)
                  ),
                  x('a:prstGeom', { prst: 'rect' }, x('a:avLst'))
                )
              )
            )
          )
        )
      )
    );
  }
}

/** Text as w:t, each part with the source it came from when it has one. */
function mapped(c: HChild): string {
  const all = textOf(c)!;
  const runs = typeof c === 'string' ? [] : (c.runs ?? []);
  let out = '';
  let at = 0;
  for (const r of runs) {
    out +=
      text(all.slice(at, r.at)) +
      text(all.slice(r.at, r.at + r.length), `${r.start}-${r.end}`);
    at = r.at + r.length;
  }
  return out + text(all.slice(at));
}

/** The label LaTeX gives item `n` at this level (\labelenumi … iv). */
function isNumber(label: string, level: number, n: number): boolean {
  switch (level) {
    case 1:
      return label === `${n}.`;
    case 2:
      return label === `(${String.fromCharCode(96 + n)})`;
    case 3:
      return /^[ivxlcdm]+\.$/.test(label);
    default:
      return label === `${String.fromCharCode(64 + n)}.`;
  }
}

/** multline: its first line at the left, its last at the right. */
function cellAlign(cell: HElement): Align | undefined {
  const cls = classesOf(cell);
  return cls.includes('first')
    ? 'left'
    : cls.includes('last')
      ? 'right'
      : undefined;
}

function mathParagraph(content: string, align?: Align): string {
  return x(
    'm:oMathPara',
    {},
    align ? x('m:oMathParaPr', {}, x('m:jc', { 'm:val': align })) : '',
    content
  );
}

const gridXml = (widths: number[]) =>
  x('w:tblGrid', {}, ...widths.map((w) => x('w:gridCol', { 'w:w': w })));

function tableProps(o: {
  width: number;
  indent: number;
  margin: number;
  align?: Align;
  fixed?: boolean;
}): string {
  const placed = o.align === 'center' || o.align === 'right';
  return x(
    'w:tblPr',
    {},
    x('w:tblW', { 'w:w': o.width, 'w:type': 'dxa' }),
    placed ? x('w:jc', { 'w:val': o.align }) : '',
    placed ? '' : x('w:tblInd', { 'w:w': o.indent, 'w:type': 'dxa' }),
    x('w:tblLayout', { 'w:type': o.fixed ? 'fixed' : 'autofit' }),
    x(
      'w:tblCellMar',
      {},
      x('w:left', { 'w:w': o.margin, 'w:type': 'dxa' }),
      x('w:right', { 'w:w': o.margin, 'w:type': 'dxa' })
    )
  );
}
