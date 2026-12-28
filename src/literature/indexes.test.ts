import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { crossref, openAlex, semanticScholar } from './indexes.ts';

describe('OpenAlex', () => {
  test('sends the words, and the key only when there is one', () => {
    const plain = new URL(openAlex.request('sparse attention', {}).url);
    assert.equal(
      plain.origin + plain.pathname,
      'https://api.openalex.org/works'
    );
    assert.equal(plain.searchParams.get('search'), 'sparse attention');
    assert.equal(plain.searchParams.has('api_key'), false);
    const keyed = new URL(openAlex.request('x', { openAlexKey: 'k1' }).url);
    assert.equal(keyed.searchParams.get('api_key'), 'k1');
  });
  test('reads a work, its abstract put back in order', () => {
    const [p, ...rest] = openAlex.parse({
      results: [
        {
          id: 'https://openalex.org/W1',
          doi: 'https://doi.org/10.1000/abc',
          display_name: 'Light',
          publication_year: 2020,
          type: 'preprint',
          cited_by_count: 4,
          is_retracted: true,
          authorships: [
            {
              author: {
                display_name: 'Ann Lee',
                orcid: 'https://orcid.org/0000-0001-2345-6789',
              },
              institutions: [{ display_name: 'MIT' }],
            },
          ],
          primary_location: {
            landing_page_url: 'https://j.org/1',
            source: { display_name: 'J. Light' },
          },
          open_access: { oa_url: 'https://j.org/1.pdf' },
          abstract_inverted_index: { need: [1], Plants: [0], light: [2, 3] },
        },
        { id: 'no title' },
        null,
      ],
    });
    assert.deepEqual(rest, []);
    assert.deepEqual(p, {
      kind: 'preprint',
      title: 'Light',
      authors: [
        {
          name: 'Ann Lee',
          orcid: '0000-0001-2345-6789',
          institution: 'MIT',
        },
      ],
      year: '2020',
      venue: 'J. Light',
      doi: '10.1000/abc',
      url: 'https://j.org/1',
      openAccess: 'https://j.org/1.pdf',
      abstract: 'Plants need light light',
      citations: 4,
      retracted: true,
      sources: ['OpenAlex'],
    });
  });
  test('an absurd word position cannot make a huge abstract', () => {
    const [p] = openAlex.parse({
      results: [{ title: 'T', abstract_inverted_index: { a: [1e9], b: 'x' } }],
    });
    assert.equal(p.abstract, 'a');
  });
});

describe('Crossref', () => {
  test('request and answer', () => {
    const url = new URL(crossref.request('light growth', {}).url);
    assert.equal(
      url.origin + url.pathname,
      'https://api.crossref.org/v1/works'
    );
    assert.equal(url.searchParams.get('query.bibliographic'), 'light growth');
    const papers = crossref.parse({
      message: {
        items: [
          {
            DOI: '10.1000/Z',
            title: ['Growth in <i>light</i>'],
            author: [
              {
                given: 'Ann',
                family: 'Lee',
                ORCID: 'http://orcid.org/0000-0001-2345-678X',
              },
              { name: 'The Group' },
            ],
            issued: { 'date-parts': [[2019, 2]] },
            'container-title': ['Journal'],
            abstract: '<jats:p>Grows.</jats:p>',
            'is-referenced-by-count': 9,
            URL: 'https://doi.org/10.1000/z',
          },
          { DOI: '10.1000/journal', title: [], type: 'journal' },
        ],
      },
    });
    assert.equal(papers.length, 1);
    assert.equal(papers[0].title, 'Growth in light');
    assert.deepEqual(papers[0].authors, [
      { name: 'Ann Lee', orcid: '0000-0001-2345-678X' },
      { name: 'The Group' },
    ]);
    assert.equal(papers[0].year, '2019');
    assert.equal(papers[0].abstract, 'Grows.');
    assert.equal(papers[0].citations, 9);
  });
});

describe('Semantic Scholar', () => {
  test('hyphens become spaces, as its search asks', () => {
    const url = new URL(semanticScholar.request('self-attention x', {}).url);
    assert.equal(
      url.origin + url.pathname,
      'https://api.semanticscholar.org/graph/v1/paper/search'
    );
    assert.equal(url.searchParams.get('query'), 'self attention x');
  });
  test('an arXiv paper gets its DOI, so it can be added', () => {
    const [p] = semanticScholar.parse({
      data: [
        {
          title: 'Sparse',
          abstract: null,
          authors: [{ name: 'Ann Lee' }],
          year: 2021,
          venue: 'arXiv',
          externalIds: { ArXiv: '2101.00001' },
          citationCount: 2,
          url: 'https://www.semanticscholar.org/paper/1',
          openAccessPdf: { url: 'https://arxiv.org/pdf/2101.00001' },
        },
      ],
    });
    assert.equal(p.doi, '10.48550/arXiv.2101.00001');
    assert.equal(p.openAccess, 'https://arxiv.org/pdf/2101.00001');
    assert.equal(p.abstract, '');
  });
});

test('an answer of another shape holds no papers', () => {
  for (const index of [openAlex, crossref, semanticScholar])
    for (const answer of [null, [], {}, { results: 1, data: 'x', message: 3 }])
      assert.deepEqual(index.parse(answer), []);
});
