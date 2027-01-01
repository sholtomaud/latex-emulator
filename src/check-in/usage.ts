/**
 * The tokens a streamed reply says it used (ADR 0096). Claude reports them
 * in `message_start` and, cumulatively, in `message_delta`; the
 * OpenAI-compatible providers in the `usage` of a last chunk, OpenRouter
 * always and the others when asked with `stream_options.include_usage`. Pure.
 */
const FIELDS = [
  // Claude: the cached parts are not in input_tokens.
  'input_tokens',
  'cache_creation_input_tokens',
  'cache_read_input_tokens',
  'output_tokens',
  // OpenAI-compatible: the cached part is in prompt_tokens.
  'prompt_tokens',
  'completion_tokens',
] as const;

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

export class UsageMeter {
  private counts = new Map<string, number>();

  /** One SSE `data:` payload. */
  feed(data: string): void {
    let json: unknown;
    try {
      json = JSON.parse(data);
    } catch {
      return;
    }
    if (!isRecord(json)) return;
    const from = isRecord(json.message) ? json.message : json;
    if (!isRecord(from.usage)) return;
    for (const f of FIELDS) {
      const n = from.usage[f];
      // Cumulative: a later count replaces the one before.
      if (typeof n === 'number' && n >= 0) this.counts.set(f, n);
    }
  }

  /** Null until both what was sent and what came back have been counted. */
  total(): number | null {
    const has = (...f: string[]) => f.some((x) => this.counts.has(x));
    if (
      !has('input_tokens', 'prompt_tokens') ||
      !has('output_tokens', 'completion_tokens')
    )
      return null;
    return [...this.counts.values()].reduce((a, b) => a + b, 0);
  }
}
