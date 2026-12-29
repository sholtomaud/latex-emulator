import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { FeedReader } from './feed-reader.ts';
import type { ReaderDeps } from './feed-reader.ts';

const feed = (collected: string) =>
  JSON.stringify({ version: 1, collected, sources: [], items: [] });

function setup(fetch: ReaderDeps['fetch']) {
  const cache = new Map<string, string>();
  const clock = { now: 0 };
  const reader = new FeedReader({
    fetch,
    keep: async (file, text) => void cache.set(file, text),
    kept: async (file) => cache.get(file) ?? null,
    now: () => clock.now,
  });
  return { cache, clock, reader };
}

describe('FeedReader', () => {
  test('reads a feed once in six hours, and keeps a copy', async () => {
    let n = 0;
    const { cache, clock, reader } = setup(async () => feed(`day ${++n}`));
    assert.equal((await reader.get('a.json'))?.collected, 'day 1');
    assert.equal((await reader.get('a.json'))?.collected, 'day 1');
    clock.now = 7 * 3600_000;
    assert.equal((await reader.get('a.json'))?.collected, 'day 2');
    assert.equal(cache.get('a.json'), feed('day 2'));
  });

  test('uses the last copy when offline, or when the answer isn’t a feed', async () => {
    for (const fetch of [
      async () => '<!doctype html>',
      () => Promise.reject(new Error('offline')),
    ]) {
      const { cache, reader } = setup(fetch);
      assert.equal(await reader.get('a.json'), null);
      cache.set('a.json', feed('yesterday'));
      assert.equal((await reader.get('a.json'))?.collected, 'yesterday');
    }
  });

  test('a browser without a cache still reads the feed', async () => {
    const broken = () => Promise.reject(new Error('blocked'));
    const online = new FeedReader({
      fetch: async () => feed('today'),
      keep: broken,
      kept: broken,
      now: () => 0,
    });
    assert.equal((await online.get('a.json'))?.collected, 'today');
    const offline = new FeedReader({
      fetch: broken,
      keep: broken,
      kept: broken,
      now: () => 0,
    });
    assert.equal(await offline.get('a.json'), null);
  });
});

test('the journals are read the same way, and none is an empty list', async () => {
  const { reader } = setup(async () =>
    JSON.stringify({ version: 1, journals: [['1234-5678', 12, '']] })
  );
  assert.equal((await reader.journals()).get('1234-5678')?.weeks, 12);
  const { reader: none } = setup(async () => '<!doctype html>');
  assert.equal((await none.journals()).size, 0);
});
