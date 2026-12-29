import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Topic } from '../literature/radar/topic.ts';
import { suggestKeywords } from './keywords.ts';

const topic = (title: string, abstract = ''): Topic => ({
  title,
  abstract,
  authors: [],
  headings: [],
  claims: [],
  replication: false,
});

test('keywords are the title’s phrases, then the abstract’s commonest', () => {
  assert.deepEqual(
    suggestKeywords(
      topic(
        'Soil carbon in drained peatlands: a new model',
        'We study soil carbon. Water tables matter. Water tables fall.'
      )
    ).slice(0, 3),
    ['soil carbon', 'drained peatlands', 'water tables matter']
  );
});

test('words that name no subject, and long runs, are left out', () => {
  assert.deepEqual(suggestKeywords(topic('A new method for the study of')), []);
  assert.deepEqual(
    suggestKeywords(topic('Peat', 'Alpha bravo charlie delta echo.')),
    ['peat']
  );
  assert.deepEqual(suggestKeywords(topic('')), []);
});
