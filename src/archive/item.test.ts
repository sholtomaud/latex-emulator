import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LICENCES } from '../provenance/details.ts';
import type { Details } from '../provenance/details.ts';
import { FakeArchive } from './fake-archive.ts';
import {
  findItem,
  itemAddress,
  parseItem,
  suggestedId,
  uploadAddress,
} from './item.ts';

const V = {
  version: '1.0.0',
  label: '',
  createdAt: Date.UTC(2026, 11, 28),
  sha256: '2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824',
};
const D: Details = {
  title: 'Énergie & growth: a study',
  creators: [
    { name: 'Lee, Ann', orcid: '', affiliation: '' },
    { name: 'Kim, Bo', orcid: '', affiliation: '' },
  ],
  abstract: 'If a < b, plants grow.',
  keywords: ['light', 'plants, green'],
  licence: 'cc-by-4.0',
  kind: 'preprint',
  communities: [],
  articleDoi: '',
};

test('an item’s name says what it is and is nobody else’s', () => {
  assert.equal(
    suggestedId(D.title, V),
    'energie-growth-a-study-v1.0.0-2cf24dba'
  );
  assert.equal(suggestedId('東京', V), 'paper-v1.0.0-2cf24dba');
  assert.ok(parseItem(suggestedId('x'.repeat(300), V)));
});

test('the upload page opens filled in', () => {
  const url = new URL(uploadAddress(D, V, '10.5281/zenodo.1'));
  assert.equal(url.origin + url.pathname, 'https://archive.org/upload/');
  assert.deepEqual(Object.fromEntries(url.searchParams), {
    identifier: 'energie-growth-a-study-v1.0.0-2cf24dba',
    title: 'Énergie & growth: a study (v1.0.0)',
    description: `If a &lt; b, plants grow.<br><br>SHA-256 of the .tex file: ${V.sha256}<br><br>https://doi.org/10.5281/zenodo.1`,
    creator: 'Lee, Ann; Kim, Bo',
    date: '2026-12-28',
    subject: 'light,plants  green',
    licenseurl: 'https://creativecommons.org/licenses/by/4.0/',
  });
});

test('every licence offered has its page; what is empty is left out', () => {
  for (const [licence] of LICENCES)
    assert.match(uploadAddress({ ...D, licence }, V, ''), /licenseurl=https/);
  const bare = uploadAddress({ ...D, licence: 'other', keywords: [] }, V, '');
  assert.doesNotMatch(bare, /licenseurl|subject|doi\.org/);
});

test('an abstract too long for an address is left out', () => {
  const url = uploadAddress({ ...D, abstract: 'long '.repeat(3000) }, V, '');
  assert.ok(url.length < 2000);
  assert.match(url, /SHA-256/);
});

test('an item is given by its address or its name', () => {
  const id = 'light-v1.0.0-2cf24dba';
  assert.equal(parseItem(` ${itemAddress(id)}?x=1 `), id);
  assert.equal(parseItem(`https://archive.org/download/${id}/a.tex`), id);
  assert.equal(parseItem(id), id);
  assert.equal(parseItem('https://evil.org/details/x'), '');
  assert.equal(parseItem(''), '');
});

test('an item is found, with the files that are the version’s own', async () => {
  const site = new FakeArchive();
  const known = new Map([['aa', 'light.tex']]);
  assert.equal(await findItem(site, 'light', known), null);
  site.items.set('light', ['bb', 'aa']);
  assert.deepEqual(await findItem(site, 'light', known), ['light.tex']);
  site.items.set('light', []);
  assert.deepEqual(await findItem(site, 'light', known), []);
  site.answer = () => Response.json({ metadata: {}, files: [null] });
  assert.deepEqual(await findItem(site, 'light', known), []);
  site.answer = () => Response.json({ metadata: {} });
  assert.deepEqual(await findItem(site, 'light', known), []);
});
