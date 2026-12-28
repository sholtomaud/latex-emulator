/**
 * A .docx as its paragraphs, tracked changes and comments (ADR 0045). The
 * paragraphs are the text with every tracked change accepted, which is what
 * the co-author wants it to say; the deletions are remembered only to know
 * whose they are. Pure.
 */
import type { Range } from '../latex/source.ts';
import type { ZipFile } from '../util/zip.ts';
import { child, elementsOf, readXml, textIn } from './xml-reader.ts';
import type { XmlElement } from './xml-reader.ts';

/** Who made a change, and when (ms since the epoch). */
export interface Who {
  name: string;
  at: number | null;
}

/** A stretch of a paragraph. All kinds but text take up one character. */
export interface Span {
  kind: 'text' | 'math' | 'note' | 'image';
  /** The text; a formula's characters; a footnote's id. */
  text: string;
  bold?: boolean;
  italic?: boolean;
  /** Inserted, and by whom. */
  by?: Who;
  /** In our own export: the source it came from. */
  src?: Range;
}

export interface WordPara {
  style: string;
  /** In a table. */
  cell?: boolean;
  spans: Span[];
  /** Deletions, at a character of the text without them. */
  cuts?: { at: number; by: Who }[];
}

export interface WordComment {
  /** Where in the text it is: a paragraph and a character of it. */
  from: [number, number];
  to: [number, number];
  resolved: boolean;
  /** The comment, then its replies. */
  messages: { name: string; at: number | null; text: string }[];
}

export interface WordText {
  /** What the export wrote in the file's properties, if it is still there. */
  exportId: string | null;
  body: WordPara[];
  /** The footnotes, in the order of their marks. */
  notes: WordPara[];
  comments: WordComment[];
  /** Tracked changes to formatting only, which stay in Word. */
  formatting: number;
}

/** The property that says which export a file came from. */
export const EXPORT_PROPERTY = 'LaTeX Emulator export';

export const lengthOf = (s: Span) => (s.kind === 'text' ? s.text.length : 1);
export const paraLength = (p: WordPara) =>
  p.spans.reduce((n, s) => n + lengthOf(s), 0);

const whoOf = (el: XmlElement): Who => {
  const at = Date.parse(el.attrs['w:date'] ?? '');
  return {
    name: (el.attrs['w:author'] ?? '').trim(),
    at: Number.isNaN(at) ? null : at,
  };
};

const isOn = (el: XmlElement | undefined) =>
  !!el && !['0', 'false', 'off', 'none'].includes(el.attrs['w:val'] ?? '');

const srcOf = (el: XmlElement): Range | undefined => {
  const m = /^(\d+)-(\d+)$/.exec(el.attrs.src ?? '');
  return m ? { start: Number(m[1]), end: Number(m[2]) } : undefined;
};

const INSERTED = new Set(['w:ins', 'w:moveTo']);
const DELETED = new Set(['w:del', 'w:moveFrom']);
/** Containers whose content is just the paragraph's. */
const THROUGH = new Set([
  'w:hyperlink',
  'w:smartTag',
  'w:fldSimple',
  'w:sdt',
  'w:sdtContent',
  'w:customXml',
  'w:bdo',
  'w:dir',
]);

interface Inside {
  by?: Who;
  cut?: Who;
}

/** Reads paragraphs one after another, joining those whose mark is deleted. */
class ParagraphReader {
  paras: WordPara[] = [];
  /** Where each comment starts and ends. */
  marks = new Map<string, { from?: [number, number]; to?: [number, number] }>();
  formatting = 0;
  private joining = false;

  blocks(parent: XmlElement, cell = false) {
    for (const el of elementsOf(parent)) {
      if (el.tag === 'w:p') this.paragraph(el, cell);
      else if (el.tag === 'w:tbl')
        for (const row of elementsOf(el))
          for (const c of elementsOf(row))
            if (c.tag === 'w:tc') {
              this.blocks(c, true);
              this.joining = false;
            }
            // A cell or a row in a content control.
            else if (THROUGH.has(c.tag)) this.blocks(c, true);
            else this.anchor(c);
      else if (THROUGH.has(el.tag) || INSERTED.has(el.tag))
        this.blocks(el, cell);
      else this.anchor(el);
    }
  }

  private paragraph(el: XmlElement, cell: boolean) {
    const props = child(el, 'w:pPr');
    const style = child(props, 'w:pStyle')?.attrs['w:val'] ?? '';
    const last = this.paras.at(-1);
    if (this.joining && last) {
      // Nothing of the paragraph before is left: this one's style counts.
      if (!last.spans.length) last.style = style;
    } else
      this.paras.push({ style, ...(cell ? { cell: true } : {}), spans: [] });
    this.inline(el, {});
    const mark = child(props, 'w:rPr');
    this.joining = !!mark && elementsOf(mark).some((e) => DELETED.has(e.tag));
    if (child(props, 'w:pPrChange')) this.formatting++;
  }

  private here(): [number, number] {
    const p = this.paras.at(-1);
    return p ? [this.paras.length - 1, paraLength(p)] : [0, 0];
  }

  private anchor(el: XmlElement) {
    const start = el.tag === 'w:commentRangeStart';
    if (!start && el.tag !== 'w:commentRangeEnd') return;
    const id = el.attrs['w:id'];
    const mark = this.marks.get(id) ?? {};
    mark[start ? 'from' : 'to'] = this.here();
    this.marks.set(id, mark);
  }

  private add(span: Span, inside: Inside) {
    const p = this.paras.at(-1)!;
    if (inside.cut) {
      const at = paraLength(p);
      if (p.cuts?.at(-1)?.at !== at)
        (p.cuts ??= []).push({ at, by: inside.cut });
      return;
    }
    p.spans.push(inside.by ? { ...span, by: inside.by } : span);
  }

  private inline(parent: XmlElement, inside: Inside) {
    for (const el of elementsOf(parent)) {
      if (el.tag === 'w:r') this.run(el, inside);
      else if (INSERTED.has(el.tag))
        this.inline(el, { ...inside, by: whoOf(el) });
      else if (DELETED.has(el.tag))
        this.inline(el, { ...inside, cut: whoOf(el) });
      else if (THROUGH.has(el.tag)) this.inline(el, inside);
      else if (el.tag === 'm:oMathPara') this.inline(el, inside);
      else if (el.tag === 'm:oMath') {
        const src = srcOf(el);
        const text = mathText(el);
        this.add({ kind: 'math', text, ...(src ? { src } : {}) }, inside);
      } else this.anchor(el);
    }
  }

  private run(el: XmlElement, inside: Inside) {
    const props = child(el, 'w:rPr');
    if (child(props, 'w:rPrChange')) this.formatting++;
    const format = {
      ...(isOn(child(props, 'w:b')) ? { bold: true } : {}),
      ...(isOn(child(props, 'w:i')) ? { italic: true } : {}),
    };
    const own = srcOf(el);
    const text = (s: string, src = own) => {
      if (s)
        this.add(
          { kind: 'text', text: s, ...format, ...(src ? { src } : {}) },
          inside
        );
    };
    for (const c of elementsOf(el))
      switch (c.tag) {
        case 'w:t':
        case 'w:delText':
          text(textIn(c).replace(/\u00ad/g, ''), srcOf(c) ?? own);
          break;
        case 'w:tab':
        case 'w:br':
        case 'w:cr':
          text(' ');
          break;
        case 'w:noBreakHyphen':
          text('-');
          break;
        case 'w:footnoteReference':
          this.add(
            {
              kind: 'note',
              text: c.attrs['w:id'] ?? '',
              ...(own ? { src: own } : {}),
            },
            inside
          );
          break;
        case 'w:drawing':
        case 'w:pict':
        case 'w:object':
        case 'mc:AlternateContent':
          this.add(
            { kind: 'image', text: '', ...(own ? { src: own } : {}) },
            inside
          );
      }
  }
}

/** A formula's characters: enough to see whether it is the same one. */
function mathText(el: XmlElement): string {
  if (el.tag === 'm:t') return textIn(el).replace(/\s+/g, '');
  // Characters Word keeps in attributes: ∑, brackets, accents.
  const own = ['m:chr', 'm:begChr', 'm:endChr'].includes(el.tag)
    ? (el.attrs['m:val'] ?? '')
    : '';
  return own + elementsOf(el).map(mathText).join('');
}

export interface BodyText {
  body: WordPara[];
  notes: WordPara[];
}

/** The body and the footnotes its marks refer to, in their order. */
export function readBody(
  body: XmlElement,
  footnotes: XmlElement | null
): BodyText & { reader: ParagraphReader } {
  const reader = new ParagraphReader();
  reader.blocks(body);
  const byId = new Map(
    (footnotes ? elementsOf(footnotes) : []).map((f) => [f.attrs['w:id'], f])
  );
  const notes: WordPara[] = [];
  for (const p of reader.paras)
    for (const s of p.spans) {
      const note = s.kind === 'note' && byId.get(s.text);
      if (!note) continue;
      const inner = new ParagraphReader();
      inner.blocks(note);
      // One paragraph for each note, so notes stay in step with marks.
      notes.push({
        style: 'FootnoteText',
        spans: inner.paras.flatMap((q, i) => [
          ...(i ? [{ kind: 'text', text: ' ' } as Span] : []),
          ...q.spans,
        ]),
        cuts: inner.paras[0]?.cuts,
      });
    }
  return { body: reader.paras, notes, reader };
}

/** The comments, with their replies, in the order of their places. */
function readComments(
  parts: Map<string, XmlElement>,
  marks: ParagraphReader['marks']
): WordComment[] {
  const root = parts.get('word/comments.xml');
  if (!root) return [];
  /** Replies and "resolved" are by the comment's last paragraph. */
  const more = new Map(
    elementsOf(
      parts.get('word/commentsExtended.xml') ?? { ...root, children: [] }
    ).map((e) => [e.attrs['w15:paraId'], e.attrs])
  );
  const byPara = new Map<string, WordComment>();
  const out: WordComment[] = [];
  for (const el of elementsOf(root)) {
    if (el.tag !== 'w:comment') continue;
    const paras = elementsOf(el).filter((p) => p.tag === 'w:p');
    const reader = new ParagraphReader();
    reader.blocks(el);
    const text = reader.paras
      .map((p) =>
        p.spans
          .map((s) => s.text)
          .join('')
          .trim()
      )
      .filter(Boolean)
      .join('\n');
    const who = whoOf(el);
    const paraId = paras.at(-1)?.attrs['w14:paraId'] ?? '';
    const extra = more.get(paraId);
    const parent = byPara.get(extra?.['w15:paraIdParent'] ?? '');
    const message = { name: who.name, at: who.at, text };
    if (parent) {
      if (text) parent.messages.push(message);
      byPara.set(paraId, parent);
      continue;
    }
    const mark = marks.get(el.attrs['w:id']);
    const from = mark?.from ?? mark?.to ?? [0, 0];
    const comment: WordComment = {
      from,
      to: mark?.to ?? from,
      resolved: extra?.['w15:done'] === '1',
      messages: text ? [message] : [],
    };
    if (paraId) byPara.set(paraId, comment);
    out.push(comment);
  }
  return out
    .filter((c) => c.messages.length)
    .sort((a, b) => a.from[0] - b.from[0] || a.from[1] - b.from[1]);
}

function exportIdIn(custom: XmlElement | undefined): string | null {
  const property =
    custom && elementsOf(custom).find((p) => p.attrs.name === EXPORT_PROPERTY);
  return (property && textIn(property).trim()) || null;
}

/** Throws, with a message to show, when it isn't a Word document. */
export function readWord(files: ZipFile[]): WordText {
  const decoder = new TextDecoder();
  const parts = new Map<string, XmlElement>();
  for (const f of files)
    if (
      /^(word\/(document|footnotes|comments|commentsExtended)|docProps\/custom)\.xml$/.test(
        f.path
      )
    )
      parts.set(f.path, readXml(decoder.decode(f.bytes)));
  const body = child(parts.get('word/document.xml'), 'w:body');
  if (!body) throw new Error('This is not a Word document.');
  const { reader, ...text } = readBody(
    body,
    parts.get('word/footnotes.xml') ?? null
  );
  return {
    ...text,
    exportId: exportIdIn(parts.get('docProps/custom.xml')),
    comments: readComments(parts, reader.marks),
    formatting: reader.formatting,
  };
}
