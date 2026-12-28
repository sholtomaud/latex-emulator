/**
 * The little of DER (ITU-T X.690) that a timestamp needs: writing a request
 * and walking a reply. Pure.
 */

export interface DerNode {
  tag: number;
  /** The contents, without tag and length. */
  body: Uint8Array;
}

/** One value: its tag, its length, and its contents. */
export function der(tag: number, ...parts: Uint8Array[]): Uint8Array {
  const size = parts.reduce((n, p) => n + p.length, 0);
  const length: number[] = [];
  if (size < 0x80) length.push(size);
  else {
    for (let n = size; n; n = Math.floor(n / 256)) length.unshift(n % 256);
    length.unshift(0x80 | length.length);
  }
  const out = new Uint8Array(1 + length.length + size);
  out.set([tag, ...length]);
  let at = 1 + length.length;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

/** The values inside `bytes`, one after another. Throws when malformed. */
export function readDer(bytes: Uint8Array): DerNode[] {
  const nodes: DerNode[] = [];
  let at = 0;
  while (at < bytes.length) {
    const tag = bytes[at++];
    let size = bytes[at++];
    if (size === undefined) throw new Error('DER: cut short');
    if (size >= 0x80) {
      const count = size & 0x7f;
      if (count === 0 || count > 4) throw new Error('DER: bad length');
      size = 0;
      for (let i = 0; i < count; i++) size = size * 256 + (bytes[at++] ?? NaN);
    }
    if (!(at + size <= bytes.length)) throw new Error('DER: cut short');
    nodes.push({ tag, body: bytes.subarray(at, at + size) });
    at += size;
  }
  return nodes;
}
