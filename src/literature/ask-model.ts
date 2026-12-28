/**
 * One question to the model the author chose in Assistant setup, with no
 * tools and no history: for finding papers (ADR 0057).
 */
import { assistant } from '../assistant/assistant-service.ts';
import { PROVIDERS } from '../assistant/providers.ts';
import { runToolLoop, withHint } from '../assistant/run-tools.ts';

const current = () => assistant.store.getState().settings.provider;

export const modelName = () => PROVIDERS[current()].name;

/** Whether a question can be put to it now: it has its key, if it needs one. */
export const modelReady = () =>
  !PROVIDERS[current()].needsKey || !!assistant.config(current()).apiKey;

export async function askModel(
  system: string,
  content: string,
  signal: AbortSignal
): Promise<string> {
  const r = await runToolLoop({
    cfg: assistant.config(current()),
    system,
    history: [{ role: 'user', content }],
    tools: null,
    fetch: (url, init) => fetch(url, init),
    signal,
  });
  if (r.error) throw new Error(withHint(r.error));
  const last = r.history.at(-1);
  return last?.role === 'assistant' ? last.content : '';
}
