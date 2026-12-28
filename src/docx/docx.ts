/**
 * A document as a .docx a co-author can edit in Word (ADR 0038): rendered
 * as for the preview, then written as WordprocessingML with Word's own
 * lists, footnotes, tables and equations. Pure: bytes out.
 */
import { imageInfo } from '../images/header.ts';
import type { ImageInfo } from '../images/header.ts';
import type { LstLanguage } from '../latex/listings/language-types.ts';
import { renderDocument } from '../render/render-document.ts';
import { zip } from '../util/zip.ts';
import type { ZipFile } from '../util/zip.ts';
import { fileNameFor } from '../workspace/names.ts';
import {
  CORE_PROPERTIES,
  contentTypesXml,
  coreXml,
  customXml,
  documentXml,
  firstFooterXml,
  footnotesXml,
  numberingXml,
  pageFooterXml,
  relationsXml,
  settingsXml,
  stylesXml,
} from './parts.ts';
import type { Relation } from './parts.ts';
import { readBody } from './reader.ts';
import type { BodyText } from './reader.ts';
import { Writer } from './writer.ts';
import { readXml } from './xml-reader.ts';
import { x } from './xml.ts';

export interface DocxInput {
  /** The document's name, e.g. "A Short Example". */
  name: string;
  source: string;
  /** The references library: .bib sources by name (without .bib). */
  bibFiles: Record<string, string>;
  /** The document's Images, by stored name. */
  images: { name: string; bytes: Uint8Array }[];
  bstStyles: Record<string, string>;
  lstLanguages: Record<string, LstLanguage>;
  now: Date;
  /** Names this export in the file, to know it again (ADR 0045). */
  exportId?: string;
}

export interface Docx {
  /** "a-short-example.docx" */
  fileName: string;
  bytes: Uint8Array<ArrayBuffer>;
  /** Images Word can't show (PDF figures) or that are missing. */
  leftOut: string[];
}

type Files = Map<string, { bytes: Uint8Array; info: ImageInfo }>;

function imageFiles(input: DocxInput): Files {
  const files: Files = new Map();
  for (const { name, bytes } of input.images) {
    const info = imageInfo(bytes);
    if (info) files.set(name, { bytes, info });
  }
  return files;
}

const render = (input: DocxInput, files: Files, sources: boolean) =>
  renderDocument(input.source, {
    sources,
    today: input.now,
    bibFiles: input.bibFiles,
    bstStyles: input.bstStyles,
    lstLanguages: input.lstLanguages,
    // The name stands in for the preview's blob: URL.
    images: Object.fromEntries(
      [...files].map(([name, { info }]) => [name, { url: name, info }])
    ),
  });

/**
 * The text of the file buildDocx() makes, each part with the source it came
 * from: what a co-author's copy is compared with (ADR 0045).
 */
export function exportedText(input: DocxInput): BodyText {
  const files = imageFiles(input);
  const result = render(input, files, true);
  const writer = new Writer(result.geometry, (name) => {
    const file = files.get(name);
    return file && file.info.type !== 'pdf' ? 'rId0' : null;
  });
  const wrap = (xml: string) => readXml(x('w:body', {}, xml));
  const body = wrap(writer.document(result.tree));
  const { body: paras, notes } = readBody(
    body,
    wrap(writer.footnotes.join(''))
  );
  return { body: paras, notes };
}

export async function buildDocx(input: DocxInput): Promise<Docx> {
  const files = imageFiles(input);
  const result = render(input, files, false);

  const relations: Relation[] = [
    { id: 'rId1', type: 'styles', target: 'styles.xml' },
    { id: 'rId2', type: 'numbering', target: 'numbering.xml' },
    { id: 'rId3', type: 'settings', target: 'settings.xml' },
    { id: 'rId4', type: 'footnotes', target: 'footnotes.xml' },
    { id: 'rId5', type: 'footer', target: 'footer1.xml' },
  ];
  const media: ZipFile[] = [];
  const placed = new Map<string, string>();
  const relate = (type: string, target: string) => {
    const id = `rId${relations.length + 1}`;
    relations.push({ id, type, target });
    return id;
  };
  const writer = new Writer(result.geometry, (name) => {
    const file = files.get(name);
    if (!file || file.info.type === 'pdf') return null;
    let id = placed.get(name);
    if (!id) {
      const target = `media/image${media.length + 1}.${file.info.type}`;
      media.push({ path: `word/${target}`, bytes: file.bytes });
      placed.set(name, (id = relate('image', target)));
    }
    return id;
  });

  const body = writer.document(result.tree);
  const { geometry, firstPageFooter } = result;
  const parts: [string, string][] = [
    [
      'word/document.xml',
      documentXml(body, geometry, {
        footer: 'rId5',
        firstFooter: firstPageFooter && relate('footer', 'footer2.xml'),
        footnoteStart: writer.footnoteStart,
      }),
    ],
    ['word/styles.xml', stylesXml(geometry)],
    ['word/numbering.xml', numberingXml(writer.enumerates)],
    ['word/settings.xml', settingsXml()],
    ['word/footnotes.xml', footnotesXml(writer.footnotes)],
    ['word/footer1.xml', pageFooterXml(geometry.folio !== false)],
    ['docProps/core.xml', coreXml(result.title || input.name, input.now)],
  ];
  if (input.exportId)
    parts.push(['docProps/custom.xml', customXml(input.exportId)]);
  if (firstPageFooter)
    parts.push(['word/footer2.xml', firstFooterXml(firstPageFooter, geometry)]);

  const encoder = new TextEncoder();
  const bytes = await zip(
    [
      // First, as Word writes it.
      [
        '[Content_Types].xml',
        contentTypesXml(
          parts.map(([path]) => path),
          [...new Set(media.map((m) => m.path.replace(/^.*\./, '')))]
        ),
      ],
      [
        '_rels/.rels',
        relationsXml([
          { id: 'rId1', type: 'officeDocument', target: 'word/document.xml' },
          { id: 'rId2', type: CORE_PROPERTIES, target: 'docProps/core.xml' },
          ...(input.exportId
            ? [
                {
                  id: 'rId3',
                  type: 'custom-properties',
                  target: 'docProps/custom.xml',
                },
              ]
            : []),
        ]),
      ],
      ...parts,
      ['word/_rels/document.xml.rels', relationsXml(relations)],
    ]
      .map(([path, xml]): ZipFile => ({ path, bytes: encoder.encode(xml) }))
      .concat(media),
    input.now
  );
  return {
    fileName: fileNameFor(input.name, '.docx'),
    bytes,
    leftOut: [
      ...result.graphics.used.filter((n) => files.get(n)?.info.type === 'pdf'),
      ...result.graphics.missing,
    ],
  };
}
