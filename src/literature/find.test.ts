import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { findPapers, keywords, rankByWords } from './find.ts';
import { paper } from './test-paper.ts';

const signal = () => new AbortController().signal;
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status });

describe('keywords', () => {
  test('a question becomes the words worth searching for', () => {
    assert.equal(
      keywords('Do scaling laws still hold under sparse attention?'),
      'scaling laws hold sparse attention'
    );
  });
  test('at most ten words, once each, no search operators', () => {
    assert.equal(
      keywords('Light LIGHT "a* AND b?" c1 c2 c3 c4 c5 c6 c7 c8 c9 c10'),
      'Light c1 c2 c3 c4 c5 c6 c7 c8 c9'
    );
  });
  test('only small words: the question as it is', () => {
    assert.equal(keywords('what is it'), 'what is it');
  });
});

describe('findPapers', () => {
  test('asks every index, joins the answers, and names the ones that failed', async () => {
    const asked: string[] = [];
    const found = await findPapers(['light growth', 'plant light'], {
      fetch: async (url) => {
        asked.push(url);
        if (url.includes('openalex'))
          return json({
            results: [{ title: 'Light', doi: 'https://doi.org/10.1000/a' }],
          });
        if (url.includes('crossref'))
          return json({
            message: { items: [{ title: ['Light'], DOI: '10.1000/A' }] },
          });
        return json({}, 429);
      },
      signal: signal(),
      keys: {},
    });
    assert.equal(found.papers.length, 1);
    assert.deepEqual(found.papers[0].sources, ['OpenAlex', 'Crossref']);
    assert.deepEqual(found.problems, ['Semantic Scholar is busy (429)']);
    // OpenAlex takes every query; the others one each, to stay in their limits.
    const count = (host: string) =>
      asked.filter((u) => u.includes(host)).length;
    assert.equal(count('openalex'), 2);
    assert.equal(count('crossref'), 1);
    assert.equal(count('semanticscholar'), 1);
  });
  test('an index that can’t be reached, refuses, or answers nonsense', async () => {
    const found = await findPapers(['x'], {
      fetch: async (url) => {
        if (url.includes('openalex')) return json({}, 403);
        if (url.includes('crossref')) return new Response('<html>');
        throw new TypeError('Failed to fetch');
      },
      signal: signal(),
      keys: {},
    });
    assert.deepEqual(found.papers, []);
    assert.deepEqual(found.problems, [
      'OpenAlex answered 403',
      'Crossref’s answer could not be read',
      'Semantic Scholar couldn’t be reached',
    ]);
  });
});

describe('rankByWords', () => {
  test('the question’s words in the title, then the abstract; retracted last', () => {
    const ranked = rankByWords('Does light help growth?', [
      paper({ title: 'Rocks', doi: '1' }),
      paper({ title: 'Plants', abstract: 'Light and growth.', doi: '2' }),
      paper({
        title: 'Light and growth, retracted',
        doi: '3',
        retracted: true,
      }),
      paper({ title: 'Growth in light', doi: '4' }),
    ]);
    assert.deepEqual(
      ranked.map((r) => r.paper.doi),
      ['4', '2', '1', '3']
    );
    assert.ok(ranked[0].relevance > ranked[1].relevance);
    for (const r of ranked) assert.ok(r.relevance >= 0 && r.relevance <= 100);
  });
  test('plurals and endings count as the same word', () => {
    const [r] = rankByWords('scaling laws', [
      paper({ title: 'A scaling law' }),
    ]);
    assert.ok(r.relevance > 80);
  });
});
