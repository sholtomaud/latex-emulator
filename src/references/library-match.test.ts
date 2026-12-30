import { test } from 'node:test';
import assert from 'node:assert/strict';
import { inLibrary } from './library-match.ts';
import type { ZoteroHit } from './zotero.ts';

const entries = [
  {
    key: 'odum_environmental_1996',
    file: 'references',
    authors: 'Odum',
    year: '1996',
    title: 'Environmental Accounting: Emergy',
  },
  { key: 'x', file: 'b', authors: '', year: '', title: '' },
];
const hit = (h: Partial<ZoteroHit>): ZoteroHit => ({
  title: 'Environmental accounting – emergy',
  creators: 'Odum',
  year: '1996',
  csl: {},
  ...h,
});

test('a work is in the library when its authors, year and title are', () => {
  assert.equal(inLibrary(hit({}), entries), entries[0]);
  assert.equal(inLibrary(hit({ creators: 'Ódum' }), entries), entries[0]);
});

test('another edition, author or title is another work', () => {
  assert.equal(inLibrary(hit({ year: '1997' }), entries), undefined);
  assert.equal(inLibrary(hit({ creators: 'Brown' }), entries), undefined);
  assert.equal(inLibrary(hit({ title: 'Environmental' }), entries), undefined);
});

test('nothing to go by matches nothing', () => {
  const blank = hit({ title: '', creators: '', year: '' });
  assert.equal(inLibrary(blank, entries), undefined);
});
