/**
 * The parts of a .docx besides its text: styles, numbering, settings,
 * footnotes, footers and the package's own lists (ECMA-376 parts 1 and 2).
 * The styles take their sizes from the document class's geometry. Pure.
 */
import type { ArticleGeometry } from '../latex/classes/article.ts';
import { FONTS, TAB, fonts, paraXml, paragraph, run, text } from './blocks.ts';
import type { Align } from './blocks.ts';
import { EXPORT_PROPERTY } from './reader.ts';
import {
  BULLETS,
  BULLET_LABELS,
  LIST_INDENT,
  LIST_LABEL,
  halfPoints,
  twips,
} from './writer.ts';
import { XML_HEADER, escapeXml, x } from './xml.ts';

const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const M = 'http://schemas.openxmlformats.org/officeDocument/2006/math';
const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const NAMESPACES = {
  'xmlns:w': W,
  'xmlns:m': M,
  'xmlns:r': R,
  'xmlns:wp':
    'http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing',
  'xmlns:a': 'http://schemas.openxmlformats.org/drawingml/2006/main',
  'xmlns:pic': 'http://schemas.openxmlformats.org/drawingml/2006/picture',
};
const PACKAGE = 'http://schemas.openxmlformats.org/package/2006';
const WORD_TYPE =
  'application/vnd.openxmlformats-officedocument.wordprocessingml';

const val = (tag: string, v: string | number) => x(`w:${tag}`, { 'w:val': v });
const part = (tag: string, ...content: string[]) =>
  XML_HEADER + x(`w:${tag}`, NAMESPACES, ...content);

interface StyleSpec {
  id: string;
  /** Word's name for it, when it is one of Word's own. */
  name?: string;
  size?: number;
  bold?: boolean;
  italic?: boolean;
  font?: string;
  align?: Align;
  before?: number;
  after?: number;
  left?: number;
  right?: number;
  firstLine?: number;
  hanging?: number;
  keepNext?: boolean;
  outline?: number;
  tab?: number;
  next?: string;
}

function styleXml(s: StyleSpec): string {
  const spacing =
    s.before !== undefined || s.after !== undefined
      ? x('w:spacing', { 'w:before': s.before, 'w:after': s.after })
      : '';
  const indents = [s.left, s.right, s.firstLine, s.hanging];
  return x(
    'w:style',
    { 'w:type': 'paragraph', 'w:styleId': s.id },
    val('name', s.name ?? s.id),
    val('basedOn', 'Normal'),
    s.next ? val('next', s.next) : '',
    x('w:qFormat'),
    x(
      'w:pPr',
      {},
      s.keepNext ? x('w:keepNext') + x('w:keepLines') : '',
      s.tab
        ? x('w:tabs', {}, x('w:tab', { 'w:val': 'left', 'w:pos': s.tab }))
        : '',
      spacing,
      indents.some((i) => i !== undefined)
        ? x('w:ind', {
            'w:left': s.left,
            'w:right': s.right,
            'w:firstLine': s.firstLine,
            'w:hanging': s.hanging,
          })
        : '',
      s.align ? val('jc', s.align) : '',
      s.outline === undefined ? '' : val('outlineLvl', s.outline)
    ),
    x(
      'w:rPr',
      {},
      s.font ? fonts(s.font) : '',
      s.bold ? x('w:b') : '',
      s.italic ? x('w:i') : '',
      s.font === FONTS.tt ? x('w:noProof') : '',
      s.size ? val('sz', s.size) + val('szCs', s.size) : ''
    )
  );
}

export function stylesXml(g: ArticleGeometry): string {
  const size = (name: keyof ArticleGeometry['sizes']) =>
    halfPoints(g.sizes[name].fontSize);
  const indent = twips(g.parindent);
  const heading = (n: number, sz: number, before: number): StyleSpec => ({
    id: `Heading${n}`,
    name: `heading ${n}`,
    size: sz,
    bold: true,
    align: 'left',
    before,
    after: 100,
    keepNext: true,
    outline: n - 1,
    tab: 360 + n * 120,
    next: 'BodyTextFirst',
  });
  const toc = (n: number, left: number, hanging: number): StyleSpec => ({
    id: `TOC${n}`,
    name: `toc ${n}`,
    bold: n === 1,
    align: 'left',
    before: n === 1 ? 100 : 0,
    left: left + hanging,
    hanging,
  });
  const styles: StyleSpec[] = [
    { id: 'BodyText', name: 'Body Text', firstLine: indent },
    { id: 'BodyTextFirst', name: 'Body Text First', next: 'BodyText' },
    // article.cls: \section is \Large\bfseries, \subsection \large.
    heading(1, size('Large'), 300),
    heading(2, size('large'), 260),
    heading(3, size('normalsize'), 240),
    {
      id: 'Title',
      name: 'Title',
      size: size('LARGE'),
      align: 'center',
      before: 480,
      after: 240,
    },
    { id: 'Author', size: size('large'), align: 'center', after: 60 },
    {
      id: 'Address',
      size: size('footnotesize'),
      italic: true,
      align: 'center',
    },
    {
      id: 'Date',
      name: 'Date',
      size: size('large'),
      align: 'center',
      before: 120,
      after: 360,
    },
    { id: 'TitleNote', size: size('footnotesize') },
    {
      id: 'AbstractHeading',
      size: size('small'),
      bold: true,
      align: 'center',
      before: 120,
      after: 80,
      keepNext: true,
    },
    {
      id: 'Abstract',
      size: size('small'),
      left: 500,
      right: 500,
      firstLine: indent,
    },
    { id: 'ListParagraph', name: 'List Paragraph', before: 40, after: 40 },
    { id: 'Equation', align: 'center', before: 100, after: 100 },
    { id: 'Caption', name: 'caption', before: 160, after: 160 },
    { id: 'TableText', before: 20, after: 20 },
    {
      id: 'Code',
      font: FONTS.tt,
      align: 'left',
      before: 120,
      after: 120,
      size: size('small'),
    },
    { id: 'Algorithm', align: 'left' },
    {
      id: 'Bibliography',
      name: 'Bibliography',
      left: 440,
      hanging: 440,
      after: 80,
    },
    { id: 'Rule', size: 4, before: 60, after: 120 },
    toc(1, 0, 360),
    toc(2, 360, 560),
    toc(3, 920, 760),
    { id: 'FootnoteText', name: 'footnote text', size: size('footnotesize') },
    { id: 'Footer', name: 'footer', align: 'center' },
  ];
  const base = halfPoints(g.fontSize);
  return part(
    'styles',
    x(
      'w:docDefaults',
      {},
      x(
        'w:rPrDefault',
        {},
        x('w:rPr', {}, fonts(FONTS.body), val('sz', base), val('szCs', base))
      ),
      x('w:pPrDefault')
    ),
    x(
      'w:style',
      { 'w:type': 'paragraph', 'w:default': 1, 'w:styleId': 'Normal' },
      val('name', 'Normal'),
      x('w:qFormat'),
      x('w:pPr', {}, val('jc', 'both'))
    ),
    ...styles.map(styleXml),
    x(
      'w:style',
      { 'w:type': 'character', 'w:styleId': 'FootnoteReference' },
      val('name', 'footnote reference'),
      x('w:rPr', {}, val('vertAlign', 'superscript'))
    )
  );
}

/**
 * The bullets, and one list per enumerate: Word would otherwise count on
 * from one enumerate to the next. `starts` holds each one's level.
 */
export function numberingXml(starts: number[]): string {
  const level = (i: number, format: string, label: string) =>
    x(
      'w:lvl',
      { 'w:ilvl': i },
      val('start', 1),
      val('numFmt', format),
      val('lvlText', label),
      val('lvlJc', 'left'),
      // The paragraphs carry their own indents, by how deep they are.
      x(
        'w:pPr',
        {},
        x('w:ind', { 'w:left': LIST_INDENT, 'w:hanging': LIST_LABEL })
      )
    );
  const abstract = (id: number, levels: string[]) =>
    x(
      'w:abstractNum',
      { 'w:abstractNumId': id },
      val('multiLevelType', 'multilevel'),
      ...levels
    );
  return part(
    'numbering',
    abstract(
      0,
      BULLET_LABELS.map((b, i) => level(i, 'bullet', b))
    ),
    // article.cls, \labelenumi … \labelenumiv.
    abstract(1, [
      level(0, 'decimal', '%1.'),
      level(1, 'lowerLetter', '(%2)'),
      level(2, 'lowerRoman', '%3.'),
      level(3, 'upperLetter', '%4.'),
    ]),
    x('w:num', { 'w:numId': BULLETS }, val('abstractNumId', 0)),
    ...starts.map((at, i) =>
      x(
        'w:num',
        { 'w:numId': BULLETS + 1 + i },
        val('abstractNumId', 1),
        x('w:lvlOverride', { 'w:ilvl': at }, val('startOverride', 1))
      )
    )
  );
}

/** Footnotes 1, 2, …; −1 and 0 are the rule above them, as Word has it. */
export function footnotesXml(notes: string[]): string {
  const rule = (id: number, type: string, content: string) =>
    x(
      'w:footnote',
      { 'w:type': type, 'w:id': id },
      x('w:p', {}, x('w:r', {}, content))
    );
  return part(
    'footnotes',
    rule(-1, 'separator', x('w:separator')),
    rule(0, 'continuationSeparator', x('w:continuationSeparator')),
    ...notes
  );
}

export function settingsXml(): string {
  return part(
    'settings',
    // Every change is tracked, so the author can see each one (ADR 0038).
    x('w:trackRevisions'),
    val('defaultTabStop', 720),
    x('w:autoHyphenation'),
    x(
      'w:footnotePr',
      {},
      x('w:footnote', { 'w:id': -1 }),
      x('w:footnote', { 'w:id': 0 })
    ),
    x(
      'w:compat',
      {},
      // Word 2013 and later; without it Word opens in compatibility mode.
      x('w:compatSetting', {
        'w:name': 'compatibilityMode',
        'w:uri': 'http://schemas.microsoft.com/office/word',
        'w:val': 15,
      })
    ),
    x('m:mathPr', {}, x('m:mathFont', { 'm:val': 'Cambria Math' }))
  );
}

const field = (code: string) =>
  run(x('w:fldChar', { 'w:fldCharType': 'begin' })) +
  run(x('w:instrText', { 'xml:space': 'preserve' }, escapeXml(` ${code} `))) +
  run(x('w:fldChar', { 'w:fldCharType': 'separate' })) +
  run(text('1')) +
  run(x('w:fldChar', { 'w:fldCharType': 'end' }));

/** The page number, unless the page has none (`\pagestyle{empty}`). */
export const pageFooterXml = (numbered: boolean) =>
  part('ftr', paraXml(paragraph('Footer', numbered ? field('PAGE') : '')));

/** elsarticle's first page: "Preprint submitted to …" and the date. */
export function firstFooterXml(
  footer: { left: string; right: string },
  g: ArticleGeometry
): string {
  const props = {
    italic: true,
    size: halfPoints(g.sizes.footnotesize.fontSize),
  };
  return part(
    'ftr',
    paraXml({
      ...paragraph(
        'Footer',
        run(text(footer.left) + TAB + text(footer.right), props)
      ),
      align: 'left',
      tabs: [{ at: twips(g.textWidth), align: 'right' }],
    })
  );
}

/** The document itself: its blocks, then the page's size and margins. */
export function documentXml(
  body: string,
  g: ArticleGeometry,
  o: { footer: string; firstFooter?: string; footnoteStart: number }
): string {
  const below = g.paperHeight - g.textTop - g.textHeight;
  const footer = (type: string, id: string) =>
    x('w:footerReference', { 'w:type': type, 'r:id': id });
  return part(
    'document',
    x(
      'w:body',
      {},
      body,
      x(
        'w:sectPr',
        {},
        footer('default', o.footer),
        o.firstFooter ? footer('first', o.firstFooter) : '',
        o.footnoteStart > 1
          ? x('w:footnotePr', {}, val('numStart', o.footnoteStart))
          : '',
        x('w:pgSz', {
          'w:w': twips(g.paperWidth),
          'w:h': twips(g.paperHeight),
        }),
        x('w:pgMar', {
          'w:top': twips(g.textTop),
          'w:right': twips(g.paperWidth - g.textLeft - g.textWidth),
          'w:bottom': twips(below),
          'w:left': twips(g.textLeft),
          'w:header': 720,
          'w:footer': Math.max(360, twips(below - g.footskip)),
          'w:gutter': 0,
        }),
        o.firstFooter ? x('w:titlePg') : ''
      )
    )
  );
}

export interface Relation {
  id: string;
  /** The last part of its type: "styles", "image"… */
  type: string;
  target: string;
}

export function relationsXml(relations: Relation[]): string {
  return (
    XML_HEADER +
    x(
      'Relationships',
      { xmlns: `${PACKAGE}/relationships` },
      ...relations.map((r) =>
        x('Relationship', {
          Id: r.id,
          Type: r.type.includes('/') ? r.type : `${R}/${r.type}`,
          Target: r.target,
        })
      )
    )
  );
}

export const CORE_PROPERTIES = `${PACKAGE}/relationships/metadata/core-properties`;

export function coreXml(title: string, now: Date): string {
  const date = now.toISOString().replace(/\.\d+Z$/, 'Z');
  const stamp = (tag: string) =>
    x(`dcterms:${tag}`, { 'xsi:type': 'dcterms:W3CDTF' }, date);
  return (
    XML_HEADER +
    x(
      'cp:coreProperties',
      {
        'xmlns:cp': `${PACKAGE}/metadata/core-properties`,
        'xmlns:dc': 'http://purl.org/dc/elements/1.1/',
        'xmlns:dcterms': 'http://purl.org/dc/terms/',
        'xmlns:xsi': 'http://www.w3.org/2001/XMLSchema-instance',
      },
      x('dc:title', {}, escapeXml(title)),
      stamp('created'),
      stamp('modified')
    )
  );
}

/** The file's own properties: which export it is (ADR 0045). */
export const customXml = (exportId: string): string =>
  XML_HEADER +
  x(
    'Properties',
    {
      xmlns:
        'http://schemas.openxmlformats.org/officeDocument/2006/custom-properties',
      'xmlns:vt':
        'http://schemas.openxmlformats.org/officeDocument/2006/docPropsVTypes',
    },
    x(
      'property',
      {
        // The format id every custom property has.
        fmtid: '{D5CDD505-2E9C-101B-9397-08002B2CF9AE}',
        pid: 2,
        name: EXPORT_PROPERTY,
      },
      x('vt:lpwstr', {}, escapeXml(exportId))
    )
  );

export function contentTypesXml(parts: string[], images: string[]): string {
  const TYPES: Record<string, string> = {
    'word/document.xml': `${WORD_TYPE}.document.main+xml`,
    'word/styles.xml': `${WORD_TYPE}.styles+xml`,
    'word/numbering.xml': `${WORD_TYPE}.numbering+xml`,
    'word/settings.xml': `${WORD_TYPE}.settings+xml`,
    'word/footnotes.xml': `${WORD_TYPE}.footnotes+xml`,
    'word/footer1.xml': `${WORD_TYPE}.footer+xml`,
    'word/footer2.xml': `${WORD_TYPE}.footer+xml`,
    'docProps/core.xml':
      'application/vnd.openxmlformats-package.core-properties+xml',
    'docProps/custom.xml':
      'application/vnd.openxmlformats-officedocument.custom-properties+xml',
  };
  const byExtension = (Extension: string, ContentType: string) =>
    x('Default', { Extension, ContentType });
  return (
    XML_HEADER +
    x(
      'Types',
      { xmlns: `${PACKAGE}/content-types` },
      byExtension(
        'rels',
        'application/vnd.openxmlformats-package.relationships+xml'
      ),
      byExtension('xml', 'application/xml'),
      ...images.map((e) => byExtension(e, `image/${e}`)),
      ...parts
        .filter((p) => TYPES[p])
        .map((p) => x('Override', { PartName: `/${p}`, ContentType: TYPES[p] }))
    )
  );
}
