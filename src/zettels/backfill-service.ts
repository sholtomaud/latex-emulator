/**
 * Drafting zettels for the library, in the browser (ADR 0070 §6): the
 * plugin, the author's local model server and nothing else.
 */
import { assistant } from '../assistant/assistant-service.ts';
import { runToolLoop, withHint } from '../assistant/run-tools.ts';
import { zoteroPluginActions } from '../references/zotero-plugin-service.ts';
import { Backfill } from './backfill.ts';
import { db, zettels } from './zettels-service.ts';

/** Between works, so the computer isn't kept at full load. */
const PAUSE_MS = 1000;

/** The model that will be asked, for the author to check. */
export function localModel(): string {
  const { model, baseUrl } = assistant.config('local');
  return model ? `${model} at ${baseUrl}` : `the model at ${baseUrl}`;
}

export const backfill = new Backfill({
  zettels: () => zoteroPluginActions.zettels(),
  library: () => zoteroPluginActions.library(),
  material: (key) => zoteroPluginActions.material(key),
  create: (args) => zoteroPluginActions.callTool('zettel_create', args),
  // Always the local server, whatever the chat uses: a whole library's
  // notes aren't sent to a company, or billed for.
  async ask(system, content, signal) {
    const r = await runToolLoop({
      cfg: assistant.config('local'),
      system,
      history: [{ role: 'user', content }],
      tools: null,
      fetch: (url, init) => fetch(url, init),
      signal,
    });
    if (r.error) throw new Error(withHint(r.error));
    const last = r.history.at(-1);
    return last?.role === 'assistant' ? last.content : '';
  },
  done: {
    all: async () => (await db()).done.all(),
    add: async (key) => (await db()).done.add(key),
  },
  pause: (signal) =>
    new Promise((resolve) => {
      const timer = setTimeout(resolve, PAUSE_MS);
      signal.addEventListener('abort', () => {
        clearTimeout(timer);
        resolve();
      });
    }),
});

/** False: another tab is at it, and two would draft every work twice. */
export async function runBackfill(): Promise<boolean> {
  return navigator.locks.request(
    'latex-emulator-zettel-drafts',
    { ifAvailable: true },
    async (lock) => {
      if (!lock) return false;
      await backfill.run();
      // The inbox has them now.
      await zettels.load();
      return true;
    }
  );
}
