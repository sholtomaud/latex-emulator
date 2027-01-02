/**
 * Messages over a data channel, which carries only small pieces (ADR
 * 0103): each is JSON, deflated, sealed for the other device, then cut up.
 * The channel keeps pieces in order, so a mark on the last is enough. Pure.
 */
import type { Channel } from './keys.ts';

/** Every browser takes pieces this long. */
const PIECE = 16 * 1024;
/** Far above any document or image the app takes. */
const MAX_BYTES = 64 * 1024 * 1024;

async function through(
  bytes: Uint8Array,
  stream: ReadableWritablePair<Uint8Array, BufferSource>,
  limit = Infinity
): Promise<Uint8Array<ArrayBuffer>> {
  const reader = new Blob([new Uint8Array(bytes)])
    .stream()
    .pipeThrough(stream)
    .getReader();
  const parts: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > limit) {
      await reader.cancel();
      throw new Error('That message is too long.');
    }
    parts.push(value);
  }
  return join(parts, size);
}

function join(parts: Uint8Array[], size: number): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(size);
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

export async function pack(
  channel: Channel,
  from: string,
  message: unknown
): Promise<Uint8Array<ArrayBuffer>> {
  const json = new TextEncoder().encode(JSON.stringify(message));
  return channel.seal(
    from,
    await through(json, new CompressionStream('deflate-raw'))
  );
}

/** Null when it isn't a message from `from`. */
export async function unpack(
  channel: Channel,
  from: string,
  bytes: Uint8Array
): Promise<unknown> {
  const body = await channel.open(from, bytes);
  if (!body) return null;
  try {
    const json = await through(
      body,
      new DecompressionStream('deflate-raw'),
      MAX_BYTES
    );
    return JSON.parse(new TextDecoder().decode(json)) as unknown;
  } catch {
    return null;
  }
}

/** Each piece starts with 1 if it is the last of its message, else 0. */
export function* pieces(bytes: Uint8Array): Generator<Uint8Array<ArrayBuffer>> {
  for (let at = 0; at < bytes.length || at === 0; at += PIECE - 1) {
    const part = bytes.subarray(at, at + PIECE - 1);
    const out = new Uint8Array(part.length + 1);
    out[0] = at + PIECE - 1 >= bytes.length ? 1 : 0;
    out.set(part, 1);
    yield out;
  }
}

/** Puts pieces together again. */
export class Assembler {
  private parts: Uint8Array[] = [];
  private size = 0;

  /** The message this piece completes, or null. */
  take(piece: Uint8Array): Uint8Array<ArrayBuffer> | null {
    if (!piece.length) return null;
    this.parts.push(piece.subarray(1));
    this.size += piece.length - 1;
    if (this.size > MAX_BYTES) throw new Error('That message is too long.');
    if (piece[0] !== 1) return null;
    const whole = join(this.parts, this.size);
    this.parts = [];
    this.size = 0;
    return whole;
  }
}
