import { test } from 'node:test';
import assert from 'node:assert/strict';
import { paperToCsl, zoteroRecord } from './paper-entry.ts';
import { parseBib } from '../latex/bibtex/bib-parser.ts';
import { entryFromCsl } from '../references/lookup.ts';
import { paper } from './test-paper.ts';

test('a paper without a DOI becomes a .bib entry from its index record', () => {
  const { key, text } = entryFromCsl(
    paperToCsl(
      paper({
        title: 'Light & growth',
        authors: [{ name: 'Ann B. Lee' }, { name: 'UNESCO' }],
        year: '2001',
        venue: 'J. Light',
        url: 'https://j.org/1',
      })
    ),
    new Set()
  );
  assert.equal(key, 'lee_light_2001');
  assert.match(text, /@article\{/);
  assert.match(text, /author\s*= \{Lee, Ann B\. and \{UNESCO\}\}/);
  assert.match(text, /journal\s*= \{J\. Light\}/);
  assert.match(text, /url\s*= \{https:\/\/j\.org\/1\}/);
});

test('without a venue it is not called an article', () => {
  const csl = paperToCsl(paper({ url: 'javascript:x' })) as Record<
    string,
    unknown
  >;
  assert.equal(csl.type, 'document');
  assert.equal('URL' in csl, false);
  assert.equal('issued' in csl, false);
});

test('for Zotero, the library’s record completes the index’s', () => {
  const found = paper({
    title: 'Light and growth',
    authors: [{ name: 'Ann van Lee' }],
    year: '2001',
    doi: '10.1000/a',
    abstract: 'Plants need light.',
  });
  const [entry] = parseBib(`@inproceedings{k,
    author = {van Lee, Ann and {UNESCO} and Cher},
    title = {Light \\& growth}, booktitle = {Proc. Light}, volume = {2},
    number = {3}, pages = {10--20}, publisher = {ACM}, year = {2001}}`).entries;
  assert.deepEqual(zoteroRecord(found, entry), {
    type: 'paper-conference',
    title: 'Light and growth',
    author: [
      { family: 'van Lee', given: 'Ann' },
      { literal: 'UNESCO' },
      { literal: 'Cher' },
    ],
    issued: { 'date-parts': [[2001]] },
    DOI: '10.1000/a',
    abstract: 'Plants need light.',
    'container-title': 'Proc. Light',
    volume: '2',
    issue: '3',
    page: '10-20',
    publisher: 'ACM',
  });
});

test('for Zotero, a paper not in the library is sent as the index gave it', () => {
  const found = paper({ venue: 'J. Light' });
  assert.deepEqual(zoteroRecord(found), paperToCsl(found));
  const [misc] = parseBib('@misc{k, title = {A title}}').entries;
  assert.deepEqual(zoteroRecord(found, misc), paperToCsl(found));
});
