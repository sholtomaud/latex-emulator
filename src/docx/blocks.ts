/**
 * Word's paragraphs and runs as data, and their XML. The order of the
 * elements inside w:pPr and w:rPr is fixed by the schema (ECMA-376 part 1,
 * wml.xsd: CT_PPrBase, EG_RPrBase). Lengths are twips, 1/20 pt. Pure.
 */
import { escapeXml, x } from './xml.ts';

export type Align = 'left' | 'center' | 'right' | 'both';
export type Side = 'top' | 'bottom' | 'left' | 'right';

export interface Para {
  kind: 'p';
  style: string;
  /** Runs and equations, as XML. */
  content: string;
  keepNext?: boolean;
  pageBreakBefore?: boolean;
  num?: { id: number; level: number };
  borders?: Side[];
  tabs?: { at: number; align: 'left' | 'center' | 'right' }[];
  before?: number;
  after?: number;
  left?: number;
  right?: number;
  /** Negative: a hanging indent. */
  firstLine?: number;
  align?: Align;
}

export interface Table {
  kind: 'tbl';
  xml: string;
  /** Set apart from the text around it; Word's tables have no spacing. */
  apart?: boolean;
}

export type Block = Para | Table;

/** Run formatting; undefined leaves it to the paragraph's style. */
export interface RunProps {
  bold?: boolean;
  italic?: boolean;
  smallCaps?: boolean;
  underline?: boolean;
  font?: 'tt' | 'sf';
  /** In half-points. */
  size?: number;
  superscript?: boolean;
}

export const FONTS = {
  body: 'Cambria',
  tt: 'Courier New',
  sf: 'Arial',
} as const;

const val = (tag: string, v: string | number) => x(`w:${tag}`, { 'w:val': v });
const toggle = (tag: string, on: boolean | undefined) =>
  on === undefined ? '' : on ? x(`w:${tag}`) : val(tag, '0');

export const fonts = (name: string) =>
  x('w:rFonts', { 'w:ascii': name, 'w:hAnsi': name, 'w:cs': name });

export function runProps(p: RunProps): string {
  const inner = [
    p.font ? fonts(FONTS[p.font]) : '',
    toggle('b', p.bold),
    toggle('i', p.italic),
    toggle('smallCaps', p.smallCaps),
    // Code is not prose: no spelling marks.
    p.font === 'tt' ? x('w:noProof') : '',
    p.size === undefined ? '' : val('sz', p.size) + val('szCs', p.size),
    p.underline ? val('u', 'single') : '',
    p.superscript ? val('vertAlign', 'superscript') : '',
  ].join('');
  return inner && x('w:rPr', {}, inner);
}

export const run = (content: string, props: RunProps = {}) =>
  x('w:r', {}, runProps(props), content);

export const TAB = x('w:tab');
export const BREAK = x('w:br');

/**
 * Text as w:t; a soft hyphen and a line's end have their own elements.
 * `src` is the source it came from, never written to a file (ADR 0045).
 */
export function text(s: string, src?: string): string {
  return s
    .split(/([\u00ad\n\t])/)
    .map((part) =>
      part === ''
        ? ''
        : part === '\u00ad'
          ? x('w:softHyphen')
          : part === '\n'
            ? BREAK
            : part === '\t'
              ? TAB
              : x('w:t', { 'xml:space': 'preserve', src }, escapeXml(part))
    )
    .join('');
}

export function paragraph(style: string, content: string): Para {
  return { kind: 'p', style, content };
}

export const border = (side: string, size = 4, type = 'single') =>
  x(`w:${side}`, {
    'w:val': type,
    'w:sz': size,
    'w:space': 0,
    'w:color': 'auto',
  });

const SIDES: Side[] = ['top', 'left', 'bottom', 'right'];

export function paraXml(p: Para): string {
  const has = (...v: unknown[]) => v.some((i) => i !== undefined);
  const props = [
    val('pStyle', p.style),
    p.keepNext ? x('w:keepNext') : '',
    p.pageBreakBefore ? x('w:pageBreakBefore') : '',
    p.num
      ? x('w:numPr', {}, val('ilvl', p.num.level), val('numId', p.num.id))
      : '',
    p.borders?.length
      ? x(
          'w:pBdr',
          {},
          ...SIDES.filter((s) => p.borders!.includes(s)).map((s) => border(s))
        )
      : '',
    p.tabs?.length
      ? x(
          'w:tabs',
          {},
          ...p.tabs.map((t) =>
            x('w:tab', { 'w:val': t.align, 'w:pos': Math.round(t.at) })
          )
        )
      : '',
    has(p.before, p.after)
      ? x('w:spacing', { 'w:before': p.before, 'w:after': p.after })
      : '',
    has(p.left, p.right, p.firstLine)
      ? x('w:ind', {
          'w:left': p.left === undefined ? undefined : Math.round(p.left),
          'w:right': p.right === undefined ? undefined : Math.round(p.right),
          ...(p.firstLine === undefined
            ? {}
            : p.firstLine < 0
              ? { 'w:hanging': Math.round(-p.firstLine) }
              : { 'w:firstLine': Math.round(p.firstLine) }),
        })
      : '',
    p.align ? val('jc', p.align) : '',
  ].join('');
  return x('w:p', {}, x('w:pPr', {}, props), p.content);
}

/** A paragraph too small to notice, where Word insists on having one. */
const spacer = (before = 0) =>
  x(
    'w:p',
    {},
    x(
      'w:pPr',
      {},
      x('w:spacing', {
        'w:before': before,
        'w:after': 0,
        'w:line': 20,
        'w:lineRule': 'exact',
      }),
      x('w:rPr', {}, val('sz', 2))
    )
  );

/**
 * The blocks' XML. Word joins two tables with nothing between them, and
 * needs a paragraph after the last one.
 */
export function blocksXml(blocks: Block[]): string {
  /** Body text beside a table makes the room the table can't. */
  const room = (b: Block | undefined) =>
    b?.kind === 'tbl' && b.apart ? 200 : undefined;
  return blocks
    .map((b, i) => {
      const next = blocks[i + 1];
      if (b.kind === 'tbl')
        return (
          b.xml + (next?.kind === 'p' ? '' : spacer(b.apart ? room(next) : 0))
        );
      if (!b.style.startsWith('BodyText')) return paraXml(b);
      return paraXml({
        ...b,
        before: b.before ?? room(blocks[i - 1]),
        after: b.after ?? room(next),
      });
    })
    .join('');
}
