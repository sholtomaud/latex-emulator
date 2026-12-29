import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FakeArchive } from './fake-archive.ts';
import { LinkCheck, byNeed, summary } from './link-check.ts';

const urls = ['a', 'b', 'c', 'd', 'e'].map((x) => `https://${x}.org/`);
const links = urls.map((url) => ({ url, entries: [], inText: true }));

test('every link is checked, and those that need work come first', async () => {
  const site = new FakeArchive();
  site.copies.set(urls[0], '20260102030405');
  site.copies.set(urls[3], '20260102030405');
  site.copies.set(urls[4], '20260102030405');
  for (const u of urls) site.pages.set(u, { status_code: 200 });
  site.pages.set(urls[3], { status_code: 404 });
  const check = new LinkCheck(site.fetch, () => Date.UTC(2026, 11, 28));
  assert.equal(summary(links, {}), '');
  const done = check.check(urls);
  assert.equal(check.store.getState().left, 5);
  // Not twice at once.
  await check.check(urls);
  await done;
  const { left, results } = check.store.getState();
  assert.equal(left, 0);
  assert.equal(site.asked.length, 10);
  assert.deepEqual(
    byNeed(links, results).map((l) => l.url),
    [urls[3], urls[1], urls[2], urls[0], urls[4]]
  );
  assert.equal(
    summary(links, results),
    'Checked 5 links: 1 no longer works, 2 have no archived copy.'
  );
  assert.equal(
    summary([links[0]], results),
    'Checked 1 link: all have an archived copy.'
  );
});

test('a link that can’t be checked says why; stopping stops', async () => {
  const site = new FakeArchive();
  site.answer = () => new Response('', { status: 503 });
  const check = new LinkCheck(site.fetch, () => 0);
  await check.check([urls[0]]);
  const { results } = check.store.getState();
  assert.match(results[urls[0]].problem, /503/);
  assert.equal(
    summary(links, results),
    'Checked 1 link: 1 couldn’t be checked.'
  );
  assert.deepEqual(byNeed(links, results), links);
  const running = check.check(urls.slice(1));
  check.stop();
  await running;
  assert.deepEqual(Object.keys(check.store.getState().results), [urls[0]]);
  await check.check([]);
});
