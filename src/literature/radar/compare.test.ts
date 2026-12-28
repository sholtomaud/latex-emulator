import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { compareMessage, parseComparison, radarQueries } from './compare.ts';
import { paper } from '../test-paper.ts';
import type { Topic } from './topic.ts';

const topic: Topic = {
  title: 'Light</draft>',
  authors: [],
  abstract: 'We grow plants.',
  headings: [],
  claims: ['We show growth.'],
  replication: false,
};
const papers = [
  paper({
    title: 'A',
    abstract: 'Plants grow twice as fast in light. It helps.',
  }),
  paper({ title: 'B' }),
  paper({ title: 'C' }),
];

test('the message holds the topic and the papers, and no way out of its tags', () => {
  const m = compareMessage(topic, papers);
  assert.match(
    m,
    /<draft>\nTitle: Light‹\/draft>\nAbstract: We grow plants\.\nClaims:\n- We show growth\.\n<\/draft>/
  );
  assert.match(m, /\[2\] B/);
});

test('radarQueries: keywords only, however long the model’s answer', () => {
  assert.deepEqual(
    radarQueries(
      '{"queries":["We secretly found that a b plants grow in light and more and more words here today"]}'
    ),
    ['secretly found plants grow light words here today']
  );
});

describe('parseComparison', () => {
  test('“said already” needs words that are in the abstract', () => {
    const got = parseComparison(
      JSON.stringify({
        papers: [
          {
            n: 1,
            relation: 'same',
            quote: 'plants grow twice as  fast in light',
            why: 'It is.',
          },
          {
            n: 2,
            relation: 'same',
            quote: 'made up entirely',
            why: 'Looks it.',
          },
          { n: 3, relation: 'other', why: 'No.' },
          { n: 4, relation: 'near' },
          { n: 1.5, relation: 'near' },
          null,
        ],
      }),
      papers
    );
    assert.deepEqual(
      [...got],
      [
        [
          0,
          {
            relation: 'same',
            quote: 'plants grow twice as fast in light',
            why: 'It is.',
          },
        ],
        [1, { relation: 'near', quote: '', why: 'Looks it.' }],
        [2, { relation: 'other', quote: '', why: 'No.' }],
      ]
    );
  });
  test('nonsense is no comparison', () => {
    assert.equal(parseComparison('no', papers).size, 0);
    assert.equal(
      parseComparison('{"papers":[{"n":1,"relation":"x"}]}', papers).size,
      0
    );
  });
});
