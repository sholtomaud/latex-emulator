/**
 * What devices exchange about one document (ADR 0103): its text and what
 * the author keeps with it. A .bib file is a document of its own here.
 * Everything from another device is checked before it is used. Pure.
 */
import { parseChangeRecord } from '../changes/changes.ts';
import type { Change } from '../changes/changes.ts';
import { parseThreads } from '../comments/threads.ts';
import type { Thread } from '../comments/threads.ts';
import { sha256Hex } from '../workspace/versions.ts';

export interface Content {
  kind: 'tex' | 'bib';
  name: string;
  source: string;
  createdAt: number;
  updatedAt: number;
  changes: Change[];
  threads: Thread[];
  /** SHA-256 of each image, by its name. */
  images: Record<string, string>;
  /** Version labels, by the version's id (ADR 0006). */
  labels: Record<string, string>;
}

/** One state of a document, and the states it came from. */
export interface Revision {
  /** SHA-256 of everything else here, so equal revisions are one. */
  id: string;
  doc: string;
  parents: string[];
  at: number;
  /** The device it was written on, by name; '' for a merge. */
  device: string;
  /** SHA-256 of the content. */
  hash: string;
  /** Null: deleted. Absent: no longer kept, only its place in the history. */
  content?: Content | null;
}

const byKey = <T>(r: Record<string, T>) =>
  Object.fromEntries(Object.entries(r).sort(([a], [b]) => (a < b ? -1 : 1)));

/** The same content, always written the same way. */
export function canonical(c: Content): Content {
  return {
    kind: c.kind,
    name: c.name,
    source: c.source,
    createdAt: c.createdAt,
    updatedAt: c.updatedAt,
    changes: c.changes,
    threads: [...c.threads].sort((a, b) => (a.id < b.id ? -1 : 1)),
    images: byKey(c.images),
    labels: byKey(c.labels),
  };
}

/**
 * Nothing an author would notice differs. Where comments sit follows from
 * the text, and devices may place them differently: that alone must never
 * make a new revision, or two devices would answer each other forever.
 */
export function sameContent(a: Content | null, b: Content | null): boolean {
  if (!a || !b) return a === b;
  const gist = (c: Content) => {
    const { createdAt: _c, updatedAt: _u, ...rest } = canonical(c);
    return JSON.stringify({
      ...rest,
      changes: c.changes.map((x) => [x.id, x.group, x.old, x.note]),
      threads: rest.threads.map((t) => [
        t.id,
        t.status,
        t.messages,
        t.section,
        t.change,
      ]),
    });
  };
  return a.source === b.source && gist(a) === gist(b);
}

const revisionId = (r: Omit<Revision, 'id' | 'content'>) =>
  sha256Hex(
    JSON.stringify([r.doc, [...r.parents].sort(), r.at, r.device, r.hash])
  );

const contentHash = (c: Content | null) =>
  sha256Hex(JSON.stringify(c && canonical(c)));

export async function makeRevision(r: {
  doc: string;
  parents: string[];
  at: number;
  device: string;
  content: Content | null;
}): Promise<Revision & { content: Content | null }> {
  const content = r.content && canonical(r.content);
  const rest = {
    doc: r.doc,
    parents: [...r.parents].sort(),
    at: r.at,
    device: r.device,
    hash: await contentHash(content),
  };
  return { id: await revisionId(rest), ...rest, content };
}

const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
const isNum = (v: unknown): v is number =>
  typeof v === 'number' && Number.isFinite(v);
const isStr = (v: unknown): v is string => typeof v === 'string';
export const isSha = (v: unknown): v is string =>
  isStr(v) && /^[0-9a-f]{64}$/.test(v);

function strings(v: unknown, ok: (s: unknown) => boolean) {
  return isObj(v)
    ? (Object.fromEntries(Object.entries(v).filter(([, x]) => ok(x))) as Record<
        string,
        string
      >)
    : {};
}

function parseContent(v: unknown): Content | null {
  if (!isObj(v) || (v.kind !== 'tex' && v.kind !== 'bib')) return null;
  const { kind, name, source, createdAt, updatedAt } = v;
  if (!isStr(name) || !isStr(source) || !isNum(createdAt) || !isNum(updatedAt))
    return null;
  const record = parseChangeRecord({
    documentId: '',
    source,
    updatedAt: 0,
    changes: v.changes,
  });
  return {
    kind,
    name,
    source,
    createdAt,
    updatedAt,
    changes: record?.changes ?? [],
    threads: parseThreads(v.threads),
    images: strings(v.images, isSha),
    labels: strings(v.labels, isStr),
  };
}

/** A revision from another device; null when it isn't a sound one. */
export async function parseRevision(v: unknown): Promise<Revision | null> {
  if (!isObj(v) || !isSha(v.id) || !isSha(v.hash) || !isStr(v.doc)) return null;
  const { id, doc, parents, at, device, hash } = v;
  if (!isNum(at) || !isStr(device)) return null;
  if (!Array.isArray(parents) || !parents.every(isSha)) return null;
  const r = { doc, parents: parents as string[], at, device, hash };
  if ((await revisionId(r)) !== id) return null;
  if (v.content === undefined) return { id, ...r };
  const content = v.content === null ? null : parseContent(v.content);
  if (v.content !== null && !content) return null;
  if ((await contentHash(content)) !== hash) return null;
  return { id, ...r, content };
}
