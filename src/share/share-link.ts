/**
 * Share for feedback (ADR 0031): the whole document travels in the link's
 * #fragment, which browsers never send to a server, so nothing is uploaded.
 * A reviewer's comments come back the same way. The payload is JSON,
 * deflated and base64url-encoded, after a version: `doc=1.…` or
 * `comments=1.…`. Links are untrusted input: decoding never throws, stops
 * inflating at a size limit, and checks every field. Pure.
 */

export interface SharedDocument {
  /** The author's document id, so comments come back to it. */
  id: string;
  name: string;
  source: string;
  /** The .bib files its \bibliography lists, cited entries only. */
  bib: Record<string, string>;
}

export interface ReviewComment {
  /** The text the reviewer selected, as rendered. */
  quote: string;
  /** Copies of the quote before it in the rendered document. */
  occurrence: number;
  text: string;
}

export interface ReviewReply {
  id: string;
  name: string;
  reviewer: string;
  comments: ReviewComment[];
}

const VERSION = '1';
/** Far above any real document; stops a crafted link from eating memory. */
const MAX_BYTES = 8 * 1024 * 1024;

function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000)
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary)
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

function fromBase64Url(text: string): Uint8Array | null {
  if (!/^[A-Za-z0-9_-]*$/.test(text)) return null;
  try {
    const binary = atob(text.replace(/-/g, '+').replace(/_/g, '/'));
    return Uint8Array.from(binary, (c) => c.charCodeAt(0));
  } catch {
    return null;
  }
}

async function transform(
  bytes: Uint8Array,
  stream: CompressionStream | DecompressionStream,
  limit = Infinity
): Promise<Uint8Array | null> {
  const writer = stream.writable.getWriter();
  void writer.write(bytes as Uint8Array<ArrayBuffer>).catch(() => {});
  void writer.close().catch(() => {});
  const reader = stream.readable.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > limit) {
        await reader.cancel().catch(() => {});
        return null;
      }
      chunks.push(value);
    }
  } catch {
    return null;
  }
  const out = new Uint8Array(size);
  let at = 0;
  for (const c of chunks) {
    out.set(c, at);
    at += c.length;
  }
  return out;
}

/** `1.` and the value, deflated and base64url-encoded. */
export async function encodePayload(value: unknown): Promise<string> {
  const json = new TextEncoder().encode(JSON.stringify(value));
  const deflated = await transform(json, new CompressionStream('deflate-raw'));
  return `${VERSION}.${toBase64Url(deflated!)}`;
}

async function decodePayload(
  fragment: string,
  key: string
): Promise<unknown | null> {
  const prefix = `${key}=${VERSION}.`;
  if (!fragment.startsWith(prefix)) return null;
  const bytes = fromBase64Url(fragment.slice(prefix.length));
  if (!bytes?.length) return null;
  const json = await transform(
    bytes,
    new DecompressionStream('deflate-raw'),
    MAX_BYTES
  );
  if (!json) return null;
  try {
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(json));
  } catch {
    return null;
  }
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
const isString = (v: unknown): v is string => typeof v === 'string';

export async function encodeShare(doc: SharedDocument): Promise<string> {
  return `doc=${await encodePayload(doc)}`;
}

export async function decodeShare(
  fragment: string
): Promise<SharedDocument | null> {
  const v = await decodePayload(fragment, 'doc');
  if (
    !isRecord(v) ||
    !isString(v.id) ||
    !isString(v.name) ||
    !isString(v.source) ||
    !isRecord(v.bib) ||
    !Object.values(v.bib).every(isString)
  )
    return null;
  return {
    id: v.id,
    name: v.name,
    source: v.source,
    bib: v.bib as Record<string, string>,
  };
}

export async function encodeReply(reply: ReviewReply): Promise<string> {
  return `comments=${await encodePayload(reply)}`;
}

export async function decodeReply(
  fragment: string
): Promise<ReviewReply | null> {
  const v = await decodePayload(fragment, 'comments');
  if (
    !isRecord(v) ||
    !isString(v.id) ||
    !isString(v.name) ||
    !isString(v.reviewer) ||
    !Array.isArray(v.comments)
  )
    return null;
  const comments: ReviewComment[] = [];
  for (const c of v.comments) {
    if (
      !isRecord(c) ||
      !isString(c.quote) ||
      !isString(c.text) ||
      !Number.isInteger(c.occurrence) ||
      (c.occurrence as number) < 0
    )
      return null;
    comments.push({
      quote: c.quote,
      occurrence: c.occurrence as number,
      text: c.text,
    });
  }
  return { id: v.id, name: v.name, reviewer: v.reviewer, comments };
}

/** location.hash without its #. */
export const readFragment = (hash: string) => hash.replace(/^#/, '');
