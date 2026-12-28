/**
 * Embeddings from a server on this computer (ADR 0024 §4, 0057), such as
 * `llama-server --embedding`: its OpenAI-compatible /embeddings. Passages
 * of the author's papers are sent, so only this computer will do. Pure:
 * fetch is passed in.
 */

/** The base address, tidied; null unless it is on this computer. */
export function localServer(address: string): string | null {
  try {
    const url = new URL(address.trim());
    return url.protocol === 'http:' &&
      ['localhost', '127.0.0.1'].includes(url.hostname)
      ? `${url.origin}${url.pathname.replace(/\/+$/, '')}`
      : null;
  } catch {
    return null;
  }
}

export interface Embedded {
  /** Unit vectors, one for each text. */
  vectors: Float32Array[];
  /** What made them: vectors of two models can't be compared. */
  model: string;
}

const BATCH = 32;

function unit(embedding: unknown): Float32Array | null {
  if (!Array.isArray(embedding) || !embedding.length) return null;
  const v = Float32Array.from(embedding, Number);
  const length = Math.hypot(...v);
  return Number.isFinite(length) && length > 0
    ? v.map((x) => x / length)
    : null;
}

export async function embed(
  server: string,
  texts: string[],
  {
    fetch,
    signal,
  }: {
    fetch: (url: string, init: RequestInit) => Promise<Response>;
    signal: AbortSignal;
  }
): Promise<Embedded> {
  const hint = 'Start llama-server with --embedding and an embedding model.';
  const vectors: Float32Array[] = [];
  let model = server;
  for (let i = 0; i < texts.length; i += BATCH) {
    const input = texts.slice(i, i + BATCH);
    let response: Response;
    try {
      response = await fetch(`${server}/embeddings`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ input }),
        signal,
      });
    } catch {
      throw new Error(
        `The embedding server couldn’t be reached at ${server}. ${hint}`
      );
    }
    if (!response.ok)
      throw new Error(
        `The embedding server answered ${response.status}. ${hint}`
      );
    const answer = (await response.json().catch(() => null)) as {
      model?: unknown;
      data?: { index?: number; embedding?: unknown }[];
    } | null;
    const got = input.map((_, n) =>
      unit(answer?.data?.find?.((d) => d.index === n)?.embedding)
    );
    if (!got.every((v) => v !== null))
      throw new Error(`The server gave no embeddings. ${hint}`);
    vectors.push(...got);
    model = `${server} ${String(answer?.model ?? '')}`.trim();
  }
  return { vectors, model };
}
