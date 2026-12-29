import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FakeArchive } from './fake-archive.ts';
import {
  ask,
  checkLife,
  copiesAddress,
  findCopy,
  saveAddress,
  stampTime,
} from './wayback.ts';

const NOW = Date.UTC(2026, 11, 28, 9);
const PAGE = 'https://a.org/x?y=1&z=2';

test('the latest copy of a page is found, or none', async () => {
  const site = new FakeArchive();
  assert.equal(await findCopy(site, PAGE, NOW), null);
  assert.equal(
    site.asked[0],
    `https://archive.org/wayback/available?url=${encodeURIComponent(PAGE)}&timestamp=20261228090000`
  );
  site.copies.set(PAGE, '20260102030405');
  assert.deepEqual(await findCopy(site, PAGE, NOW), {
    url: `https://web.archive.org/web/20260102030405/${PAGE}`,
    at: Date.UTC(2026, 0, 2, 3, 4, 5),
  });
  assert.ok(Number.isNaN(stampTime('2026')));
});

test('an answer that points elsewhere is not a copy', async () => {
  const site = new FakeArchive();
  site.answer = () =>
    Response.json({
      archived_snapshots: {
        closest: {
          available: true,
          url: 'https://evil.org/',
          timestamp: '20260102030405',
        },
      },
    });
  assert.equal(await findCopy(site, PAGE, NOW), null);
});

test('a page is called gone only when that is sure', async () => {
  const site = new FakeArchive();
  const life = async (page: Record<string, unknown>) => {
    site.pages.set(PAGE, page);
    return checkLife(site, PAGE);
  };
  assert.equal(await checkLife(site, PAGE), 'unknown');
  assert.equal(await life({ dns_record_found: false }), 'gone');
  assert.equal(await life({ status_code: 404 }), 'gone');
  assert.equal(await life({ testdeadlink_status_code: 410 }), 'gone');
  // One of the two was turned away or fooled.
  assert.equal(
    await life({ status_code: 404, testdeadlink_status_code: 200 }),
    'answers'
  );
  assert.equal(await life({ status_code: 403 }), 'unknown');
  assert.equal(await life({}), 'unknown');
});

test('what goes wrong is said', async () => {
  const site = new FakeArchive();
  const says = async (answer: () => Response, words: RegExp) => {
    site.answer = answer;
    await assert.rejects(ask(site, 'https://archive.org/x'), words);
  };
  await says(() => new Response('', { status: 429 }), /too many requests/);
  await says(() => new Response('', { status: 503 }), /status 503/);
  await says(() => new Response('<html>'), /can’t be read/);
  await says(() => {
    throw new TypeError('blocked');
  }, /Couldn’t reach archive\.org/);
  const stopped = AbortSignal.abort();
  await assert.rejects(checkLife({ ...site, signal: stopped }, PAGE));
});

test('saving and browsing are pages the author opens', () => {
  assert.equal(saveAddress(PAGE), `https://web.archive.org/save/${PAGE}`);
  assert.equal(copiesAddress(PAGE), `https://web.archive.org/web/*/${PAGE}`);
});
