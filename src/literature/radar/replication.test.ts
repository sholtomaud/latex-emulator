import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { findMaterials, framing } from './replication.ts';
import { paper } from '../test-paper.ts';

const signal = new AbortController().signal;

describe('findMaterials', () => {
  test('what DataCite links to the study, and links in its abstract', async () => {
    let asked = '';
    const got = await findMaterials(
      paper({
        doi: '10.1000/light',
        abstract: 'Code: https://github.com/lee/light. See also http://x.org/a',
      }),
      async (url) => {
        asked = url;
        return new Response(
          JSON.stringify({
            data: [
              {
                attributes: {
                  doi: '10.5281/zenodo.1',
                  titles: [{ title: 'Light data' }],
                  types: { resourceTypeGeneral: 'Dataset' },
                },
              },
              {
                attributes: {
                  doi: '10.5281/zenodo.2',
                  titles: [{ title: 'A talk' }],
                  types: { resourceTypeGeneral: 'Audiovisual' },
                },
              },
              null,
            ],
          })
        );
      },
      signal
    );
    const url = new URL(asked);
    assert.equal(url.origin + url.pathname, 'https://api.datacite.org/dois');
    assert.equal(
      url.searchParams.get('query'),
      'relatedIdentifiers.relatedIdentifier:"10.1000/light"'
    );
    assert.deepEqual(got, {
      failed: false,
      materials: [
        {
          kind: 'Dataset',
          title: 'Light data',
          url: 'https://doi.org/10.5281/zenodo.1',
        },
        {
          kind: 'Code',
          title: 'github.com/lee/light',
          url: 'https://github.com/lee/light',
        },
      ],
    });
  });
  test('no DOI: not asked; no answer: said so', async () => {
    const none = await findMaterials(
      paper({}),
      async () => assert.fail(),
      signal
    );
    assert.deepEqual(none, { failed: false, materials: [] });
    for (const answer of [
      async () => {
        throw new TypeError('x');
      },
      async () => new Response('', { status: 500 }),
      async () => new Response('<p>'),
    ])
      assert.equal(
        (await findMaterials(paper({ doi: '10.1000/a' }), answer, signal))
          .failed,
        true
      );
  });
});

test('framing: a sentence to start from, for each kind of repeat', () => {
  assert.match(
    framing('direct', 'light_2001'),
    /direct replication of \\citet\{light_2001\}/
  );
  assert.match(
    framing('conceptual', 'k'),
    /conceptual replication of \\citet\{k\}/
  );
  assert.match(framing('extension', 'k'), /extends \\citet\{k\}/);
});
