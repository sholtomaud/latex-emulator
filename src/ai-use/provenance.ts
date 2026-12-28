/**
 * Which of the document's text the assistant's models wrote (ADR 0040).
 * Each block the author accepted is kept with its model and the ranges of
 * its text still in the document, which follow every edit: what the author
 * types inside a block is the author's, and what they delete is gone.
 * Offsets are UTF-16, as Monaco's. Pure.
 */
import type { Range } from '../comments/anchors.ts';
import type { TextEdit } from '../changes/changes.ts';
import { diffWords } from '../changes/diff.ts';
import { PROVIDER_IDS } from '../assistant/providers.ts';
import type { ProviderId } from '../assistant/providers.ts';

/** The model that wrote something. */
export interface AiSource {
  /** 'agent': an outside agent (ADR 0054), which says only its own name. */
  provider: ProviderId | 'agent';
  /** '' when a local server didn't say. */
  model: string;
}

/** How a block got into the document. */
export const VIAS = ['insert', 'edit', 'suggestion', 'copied'] as const;
export type Via = (typeof VIAS)[number];

export interface AiBlock {
  id: string;
  at: number;
  /** null: a reply from before models were recorded. */
  by: AiSource | null;
  via: Via;
  /** What the author accepted, and what it replaced. */
  text: string;
  replaced: string;
  /** Letters and digits the model added: what `remaining` is a share of. */
  letters: number;
  /** Where its text still is, in order. */
  spans: Range[];
}

/** An edit the assistant's: how it came, and from which model. */
export interface Mark {
  id: string;
  at: number;
  by: AiSource | null;
  via: Via;
}

/** Text the author removed, with the ranges in it that were a block's. */
export interface Clip {
  text: string;
  spans: { block: string; range: Range }[];
}

/** Something a model wrote in the chat, which the author may copy. */
export interface Offered {
  text: string;
  by: AiSource | null;
}

/** What is kept for a document. */
export interface AiUseRecord {
  documentId: string;
  /** The text the ranges are in, to find them if it changes elsewhere. */
  source: string;
  /** When recording began for this document. */
  since: number;
  updatedAt: number;
  blocks: AiBlock[];
  /** Each saved version's own ranges, by block. */
  versions: VersionUse[];
}

export interface VersionUse {
  id: string;
  spans: Record<string, Range[]>;
}

/** Removed text remembered, for a paste. */
const MAX_CLIPS = 20;
/** Part of a clip, or of the document, is recognised from this length. */
const MIN_MOVED = 24;
/** A whole clip is recognised from this length. */
const MIN_CLIP = 4;
/** Text copied from the chat is recognised from this length. */
const MIN_COPIED = 40;

export const letters = (s: string) => s.match(/[\p{L}\p{N}]/gu)?.length ?? 0;

/** The ranges after `e`; an edit inside one splits it. */
function shiftSpans(spans: Range[], e: TextEdit): Range[] {
  const delta = e.text.length - (e.end - e.start);
  const out: Range[] = [];
  const add = (start: number, end: number) => {
    if (end <= start) return;
    const last = out.at(-1);
    if (last?.end === start) last.end = end;
    else out.push({ start, end });
  };
  for (const s of spans) {
    add(s.start, Math.min(s.end, e.start));
    add(Math.max(s.start, e.end) + delta, s.end + delta);
  }
  return out;
}

const addSpan = (spans: Range[], s: Range) =>
  [...spans, s].sort((a, b) => a.start - b.start);

/** The blocks' ranges in part of the source, from its start. */
const cut = (blocks: AiBlock[], start: number, end: number): Clip['spans'] =>
  blocks.flatMap((b) =>
    b.spans
      .filter((s) => s.start < end && s.end > start)
      .map((s) => ({
        block: b.id,
        range: {
          start: Math.max(s.start, start) - start,
          end: Math.min(s.end, end) - start,
        },
      }))
  );

/** Where `text` was moved or copied from; null when it is new. */
function moved(
  text: string,
  source: string,
  blocks: AiBlock[],
  clips: Clip[]
): Clip['spans'] | null {
  const within = (spans: Clip['spans'], from: number) =>
    spans
      .map(({ block, range }) => ({
        block,
        range: {
          start: Math.max(range.start - from, 0),
          end: Math.min(range.end - from, text.length),
        },
      }))
      .filter(({ range }) => range.end > range.start);
  for (const c of [...clips].reverse()) {
    if (c.text === text) return c.spans;
    const i = text.length >= MIN_MOVED ? c.text.indexOf(text) : -1;
    if (i >= 0) return within(c.spans, i);
  }
  const i = text.length >= MIN_MOVED ? source.indexOf(text) : -1;
  return i < 0 ? null : cut(blocks, i, i + text.length);
}

/** The runs of `text`, at least `min` long, that `from` has too. */
export function matchRuns(text: string, from: string, min: number): Range[] {
  const at = new Map<string, number[]>();
  for (let i = 0; i + min <= from.length; i++) {
    const gram = from.slice(i, i + min);
    const seen = at.get(gram);
    if (seen) seen.push(i);
    else at.set(gram, [i]);
  }
  const runs: Range[] = [];
  for (let i = 0; i + min <= text.length;) {
    let longest = 0;
    for (const j of at.get(text.slice(i, i + min)) ?? []) {
      let n = min;
      while (i + n < text.length && text[i + n] === from[j + n]) n++;
      longest = Math.max(longest, n);
    }
    if (longest) runs.push({ start: i, end: i + longest });
    i += longest || 1;
  }
  return runs;
}

/** The reply most of `text` was copied from, and the parts that were. */
function copied(text: string, offered: Offered[]) {
  let best: { by: AiSource | null; runs: Range[] } | null = null;
  let most = 0;
  for (const o of offered) {
    const runs = matchRuns(text, o.text, MIN_COPIED);
    const size = runs.reduce((n, r) => n + r.end - r.start, 0);
    if (size > most) {
      most = size;
      best = { by: o.by, runs };
    }
  }
  return best;
}

export interface EditContext {
  /** Set when the edit puts the assistant's text in the document. */
  mark: Mark | null;
  /** Text removed lately; this adds to it. */
  clips: Clip[];
  /** What the chat has said, asked only for a long insertion. */
  offered?: () => Offered[];
  newMark: () => { id: string; at: number };
}

/** The blocks after `edits` to `source` (which don't overlap). */
export function applyBlockEdits(
  blocks: AiBlock[],
  source: string,
  edits: TextEdit[],
  { mark, clips, offered, newMark }: EditContext
): AiBlock[] {
  // Of a replacement, only the words that differ change hands.
  const hunks = [...edits]
    .sort((a, b) => a.start - b.start)
    .flatMap((e) =>
      e.end > e.start && e.text
        ? diffWords(source.slice(e.start, e.end), e.text).map((h) => ({
            start: e.start + h.start,
            end: e.start + h.end,
            text: h.text,
          }))
        : [e]
    )
    .filter((e) => e.end > e.start || e.text);
  if (!hunks.length) return blocks;
  for (const h of hunks)
    if (h.end - h.start >= MIN_CLIP)
      clips.push({
        text: source.slice(h.start, h.end),
        spans: cut(blocks, h.start, h.end),
      });
  clips.splice(0, clips.length - MAX_CLIPS);

  const block = (m: Mark, text: string, replaced: string, n: number) => ({
    ...m,
    text,
    replaced,
    letters: n,
    spans: [] as Range[],
  });
  let result = blocks;
  if (mark) {
    const [from, to] = [hunks[0].start, hunks.at(-1)!.end];
    let text = '';
    let at = from;
    for (const h of hunks) {
      text += source.slice(at, h.start) + h.text;
      at = h.end;
    }
    result = [
      ...result,
      block(
        mark,
        text,
        source.slice(from, to),
        hunks.reduce((n, h) => n + letters(h.text), 0)
      ),
    ];
  }
  // From the last: each keeps the offsets of those before it.
  for (const h of hunks.reverse()) {
    result = result.map((b) =>
      b.spans.length ? { ...b, spans: shiftSpans(b.spans, h) } : b
    );
    if (!h.text) continue;
    let mine: Clip['spans'];
    if (mark)
      mine = [{ block: mark.id, range: { start: 0, end: h.text.length } }];
    else if (h.text.length < MIN_CLIP) continue;
    else {
      const known = moved(h.text, source, blocks, clips);
      const from =
        !known && h.text.length >= MIN_COPIED
          ? copied(h.text, offered?.() ?? [])
          : null;
      if (from) {
        const m: Mark = { ...newMark(), by: from.by, via: 'copied' };
        const parts = from.runs.map((r) => h.text.slice(r.start, r.end));
        result = [
          ...result,
          block(m, parts.join(' … '), '', letters(parts.join(''))),
        ];
        mine = from.runs.map((range) => ({ block: m.id, range }));
      } else mine = known ?? [];
    }
    for (const { block: id, range } of mine)
      result = result.map((b) =>
        b.id === id
          ? {
              ...b,
              spans: addSpan(b.spans, {
                start: h.start + range.start,
                end: h.start + range.end,
              }),
            }
          : b
      );
  }
  return result;
}

/** The share of a block still there, 0 to 1; null when it added nothing. */
export function remaining(b: AiBlock, source: string): number | null {
  if (!b.letters) return null;
  const left = b.spans.reduce(
    (n, s) => n + letters(source.slice(s.start, s.end)),
    0
  );
  return Math.min(1, left / b.letters);
}

const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
const isNum = (v: unknown): v is number =>
  typeof v === 'number' && Number.isFinite(v);

/** Ranges in order that don't overlap; the rest are dropped. */
function parseSpans(v: unknown, length: number): Range[] {
  const out: Range[] = [];
  for (const s of Array.isArray(v) ? v : []) {
    if (!isObj(s) || !Number.isInteger(s.start) || !Number.isInteger(s.end))
      continue;
    const [start, end] = [s.start as number, s.end as number];
    if (start >= (out.at(-1)?.end ?? 0) && end > start && end <= length)
      out.push({ start, end });
  }
  return out;
}

function parseBlock(v: unknown, length: number): AiBlock | null {
  if (!isObj(v)) return null;
  const { id, at, by, via, text, replaced, letters: n } = v;
  if (typeof id !== 'string' || !isNum(at) || !isNum(n)) return null;
  if (typeof text !== 'string' || typeof replaced !== 'string') return null;
  if (!VIAS.includes(via as Via)) return null;
  const known =
    isObj(by) &&
    (by.provider === 'agent' ||
      PROVIDER_IDS.includes(by.provider as ProviderId)) &&
    typeof by.model === 'string';
  return {
    id,
    at,
    by: known
      ? {
          provider: by.provider as AiSource['provider'],
          model: by.model as string,
        }
      : null,
    via: via as Via,
    text,
    replaced,
    letters: n,
    spans: parseSpans(v.spans, length),
  };
}

/** A record from storage or a backup; malformed parts are dropped. */
export function parseAiUseRecord(v: unknown): AiUseRecord | null {
  if (!isObj(v) || typeof v.documentId !== 'string') return null;
  const { source, since, updatedAt } = v;
  if (typeof source !== 'string' || !isNum(since) || !isNum(updatedAt))
    return null;
  if (!Array.isArray(v.blocks) || !Array.isArray(v.versions)) return null;
  return {
    documentId: v.documentId,
    source,
    since,
    updatedAt,
    blocks: v.blocks.flatMap((b) => parseBlock(b, source.length) ?? []),
    versions: v.versions.flatMap((u) =>
      isObj(u) && typeof u.id === 'string' && isObj(u.spans)
        ? [
            {
              id: u.id,
              // In the version's own text, whose length isn't known here.
              spans: Object.fromEntries(
                Object.entries(u.spans).map(([id, s]) => [
                  id,
                  parseSpans(s, Infinity),
                ])
              ),
            },
          ]
        : []
    ),
  };
}
