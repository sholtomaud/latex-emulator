/** The published feeds in the browser: same origin, kept in the Cache API. */
import { keepsNothing } from '../policy/policy-service.ts';
import { siteUrl } from '../util/site.ts';
import { FeedReader } from './feed-reader.ts';

/** Not the service worker's prefix: it deletes its own older caches. */
const CACHE = 'public-feeds';
const address = (file: string) => siteUrl(`feeds/${file}`);

export const feeds = new FeedReader({
  fetch: async (file) => {
    const response = await fetch(address(file), {
      credentials: 'omit',
      cache: 'no-cache',
    });
    if (!response.ok) throw new Error(String(response.status));
    return response.text();
  },
  keep: async (file, text) => {
    // Where documents can't be kept, by choice or not, nothing else is.
    if (keepsNothing || !window.indexedDB) return;
    await (await caches.open(CACHE)).put(address(file), new Response(text));
  },
  kept: async (file) =>
    (await (await caches.open(CACHE)).match(address(file)))?.text() ?? null,
  now: () => Date.now(),
});
