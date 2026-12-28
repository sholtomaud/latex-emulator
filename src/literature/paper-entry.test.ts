import { test } from 'node:test';
import assert from 'node:assert/strict';
import { paperToCsl } from './paper-entry.ts';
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
