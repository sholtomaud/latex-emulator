/**
 * What a source says (ADR 0024 §5): the reader's annotations on it, and
 * its text, read a part at a time or searched for the passages on a
 * subject. Read only.
 */
import type {
  AnnotationDetail,
  FullTextResult,
  ItemAnnotations,
  SourceMaterial,
} from './protocol.ts';
import { AGENT_TAG } from './protocol.ts';
import { itemSummary } from './tool-base.ts';
import { htmlToText } from './zettel-note.ts';
import type { PortItem, ZoteroPort } from './port.ts';
import type { Schema } from './validate.ts';
import { ToolError } from './tool-base.ts';
import type { Tool } from './tool-base.ts';

const KEY: Schema = {
  type: 'string',
  pattern: '^[A-Z0-9]{8}$',
  description: 'A Zotero item key, as returned by search_items.',
};

/** Kinds of file Zotero extracts text from. */
const READABLE = new Set([
  'application/pdf',
  'application/epub+zip',
  'text/html',
  'application/xhtml+xml',
  'text/plain',
]);

/** A page break in the text Zotero extracts. */
const PAGE_BREAK = '\f';
const DEFAULT_CHARS = 12_000;
/** A passage's length, about a paragraph. */
const PASSAGE = 800;

async function itemWith(port: ZoteroPort, key: string): Promise<PortItem> {
  const item = await port.getItem(key);
  if (!item) throw new ToolError(`No item with key ${key}.`);
  return item;
}

type Attachment = PortItem['attachments'][number];

/** The attachment to read: the one asked for, else the first with text, PDFs first. */
async function readable(
  port: ZoteroPort,
  item: PortItem,
  wanted: string | undefined
): Promise<{ attachment: Attachment; text: string }> {
  const candidates = wanted
    ? item.attachments.filter((a) => a.key === wanted)
    : item.attachments
        .filter((a) => READABLE.has(a.contentType))
        .sort(
          (a, b) =>
            Number(b.contentType === 'application/pdf') -
            Number(a.contentType === 'application/pdf')
        );
  if (wanted && !candidates.length)
    throw new ToolError(`${item.key} has no attachment ${wanted}.`);
  for (const attachment of candidates) {
    const text = await port.fullText(attachment.key);
    if (text.trim()) return { attachment, text };
  }
  throw new ToolError(
    `${item.key} has no text Zotero can read: no attachment, a scan without text, or a file that isn’t on this computer.`
  );
}

/** The page an offset is on, from 1; null when the text has no page breaks. */
function pageAt(text: string, offset: number): number | null {
  if (!text.includes(PAGE_BREAK)) return null;
  return text.slice(0, offset).split(PAGE_BREAK).length;
}

const wordsOf = (s: string) =>
  new Set(s.toLowerCase().match(/[\p{L}\p{N}]{2,}/gu) ?? []);

/** The text in passages: whole pages cut at white space, with offsets. */
function passages(text: string): { offset: number; text: string }[] {
  const out: { offset: number; text: string }[] = [];
  let start = 0;
  while (start < text.length) {
    let end = Math.min(start + PASSAGE, text.length);
    const page = text.indexOf(PAGE_BREAK, start);
    if (page >= 0 && page < end) end = page + 1;
    else if (end < text.length) {
      const space = text.slice(start, end).search(/\s\S*$/);
      if (space > 0) end = start + space + 1;
    }
    out.push({ offset: start, text: text.slice(start, end) });
    start = end;
  }
  return out;
}

/**
 * The passages with most of the query's words, a rare word counting for
 * more than a common one, up to `budget` characters, in reading order.
 */
function search(text: string, query: Set<string>, budget: number) {
  const all = passages(text).map((p) => ({ ...p, words: wordsOf(p.text) }));
  const weight = new Map(
    [...query].map((w) => [
      w,
      Math.log(1 + all.length / all.filter((p) => p.words.has(w)).length),
    ])
  );
  const scored = all
    .map((p) => ({
      ...p,
      score: [...query].reduce(
        (sum, w) => sum + (p.words.has(w) ? weight.get(w)! : 0),
        0
      ),
    }))
    .filter((p) => p.score > 0)
    .sort((a, b) => b.score - a.score || a.offset - b.offset);
  let left = budget;
  const best = [];
  for (const p of scored) {
    if (p.text.length > left) break;
    left -= p.text.length;
    best.push(p);
  }
  return best.sort((a, b) => a.offset - b.offset);
}

export const SOURCE_TOOLS: Tool[] = [
  {
    name: 'get_annotations',
    title: 'Get a source’s annotations',
    description:
      'What the reader marked in a Zotero item’s attachments (PDF, EPUB, snapshot): the highlighted text, their own comment, and the page label, in reading order.',
    scope: 'read',
    inputSchema: {
      type: 'object',
      properties: {
        key: KEY,
        limit: { type: 'integer', minimum: 1, maximum: 500 },
      },
      required: ['key'],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true },
    async run(port, args): Promise<ItemAnnotations> {
      const item = await itemWith(port, args.key as string);
      const limit = (args.limit as number | undefined) ?? 100;
      const all: AnnotationDetail[] = [];
      for (const { key: attachment } of item.attachments)
        for (const { key, ...a } of await port.annotations(attachment))
          // A drawing or a picture says nothing here without a comment.
          if (a.text.trim() || a.comment.trim())
            all.push({ key, attachment, ...a });
      return { annotations: all.slice(0, limit), more: all.length > limit };
    },
  },
  {
    name: 'get_fulltext',
    title: 'Read a source’s text',
    description:
      'The text of a Zotero item’s PDF (or EPUB, snapshot), as Zotero extracts it. With query, only the passages with most of its words: use it to find what a source says on a subject. Without, the text from offset on; nextOffset is where to read on. page counts the file’s pages from 1, not the printed page number.',
    scope: 'read',
    inputSchema: {
      type: 'object',
      properties: {
        key: KEY,
        attachment: {
          type: 'string',
          pattern: '^[A-Z0-9]{8}$',
          description:
            'Which attachment, by key (get_item lists them). Default: the first with text, PDFs first.',
        },
        query: {
          type: 'string',
          minLength: 1,
          maxLength: 500,
          description: 'Words to look for, such as those of a claim.',
        },
        offset: { type: 'integer', minimum: 0 },
        max_chars: {
          type: 'integer',
          minimum: 1000,
          maximum: 50_000,
          description: `At most this many characters (default ${DEFAULT_CHARS}).`,
        },
      },
      required: ['key'],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true },
    async run(port, args): Promise<FullTextResult> {
      const query =
        args.query === undefined ? null : wordsOf(args.query as string);
      if (query && !query.size)
        throw new ToolError('Give words to look for in query.');
      const item = await itemWith(port, args.key as string);
      const { attachment, text } = await readable(
        port,
        item,
        args.attachment as string | undefined
      );
      const max = (args.max_chars as number | undefined) ?? DEFAULT_CHARS;
      const length = text.length;
      if (query)
        return {
          attachment,
          length,
          parts: search(text, query, max).map((p) => ({
            offset: p.offset,
            page: pageAt(text, p.offset),
            text: p.text,
          })),
          nextOffset: null,
        };
      const offset = (args.offset as number | undefined) ?? 0;
      if (offset >= length)
        throw new ToolError(`The text is ${length} characters long.`);
      const end = Math.min(offset + max, length);
      return {
        attachment,
        length,
        parts: [
          {
            offset,
            page: pageAt(text, offset),
            text: text.slice(offset, end),
          },
        ],
        nextOffset: end < length ? end : null,
      };
    },
  },
];

/** What to draft zettels on a work from (MATERIAL_METHOD). */
export async function material(
  port: ZoteroPort,
  key: string
): Promise<SourceMaterial> {
  const item = await itemWith(port, key);
  const { title, creators, year } = itemSummary(item);
  const marks: SourceMaterial['annotations'] = [];
  for (const a of item.attachments)
    for (const m of await port.annotations(a.key))
      if (m.text || m.comment)
        marks.push({
          text: m.text,
          comment: m.comment,
          pageLabel: m.pageLabel,
        });
  // A model's note is no evidence for another's.
  const notes = (await port.childNotes(key))
    .filter((n) => !n.tags.includes(AGENT_TAG))
    .map((n) => htmlToText(n.html))
    .filter(Boolean);
  return {
    key,
    title,
    creators,
    year,
    abstract: item.fields.abstractNote ?? '',
    annotations: marks,
    notes,
  };
}
