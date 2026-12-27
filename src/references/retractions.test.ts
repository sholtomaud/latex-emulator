import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkRetraction, retractedInTitle } from './retractions.ts';

const answer = (status: number, message: unknown = {}) => {
  const urls: string[] = [];
  return {
    urls,
    fetch: async (url: string) => {
      urls.push(url);
      return new Response(JSON.stringify({ status: 'ok', message }), {
        status,
      });
    },
  };
};
const signal = new AbortController().signal;
/** As Crossref's Retraction Watch documentation shows an update. */
const update = (type: string, source: string, DOI = '10.1/notice') => ({
  DOI,
  type,
  source,
  label: type,
  updated: { 'date-parts': [[2023, 5, 9]] },
});

test('a retracted work: its record’s updated-by names the notice; only the DOI is sent', async () => {
  const a = answer(200, {
    'updated-by': [
      update('correction', 'publisher'),
      update('retraction', 'publisher'),
      update('retraction', 'retraction-watch'),
    ],
  });
  assert.deepEqual(await checkRetraction('10.1/a(b)c', a.fetch, signal), {
    state: 'flagged',
    kind: 'retracted',
    notice: '10.1/notice',
    date: '2023-05-09',
    source: 'the publisher',
  });
  assert.deepEqual(a.urls, ['https://api.crossref.org/v1/works/10.1/a(b)c']);
});

test('Retraction Watch alone is enough, and is named; a retraction beats an expression of concern', async () => {
  const a = answer(200, {
    'updated-by': [
      update('expression_of_concern', 'publisher'),
      update('retraction', 'retraction-watch', ''),
    ],
  });
  const r = await checkRetraction('10.1/x', a.fetch, signal);
  assert.equal(r.state === 'flagged' && r.kind, 'retracted');
  assert.equal(r.state === 'flagged' && r.source, 'Retraction Watch');
  assert.equal(r.state === 'flagged' && r.notice, '');
  const concern = await checkRetraction(
    '10.1/x',
    answer(200, { 'updated-by': [{ type: 'expression-of-concern' }] }).fetch,
    signal
  );
  assert.equal(concern.state === 'flagged' && concern.kind, 'concern');
  assert.equal(concern.state === 'flagged' && concern.date, '');
});

test('withdrawn and removed works count as retracted; a correction does not', async () => {
  for (const type of ['withdrawal', 'removal', 'partial_retraction']) {
    const a = answer(200, { 'updated-by': [update(type, 'publisher')] });
    const r = await checkRetraction('10.1/x', a.fetch, signal);
    assert.equal(r.state === 'flagged' && r.kind, 'retracted', type);
  }
  for (const m of [{}, { 'updated-by': [update('correction', 'publisher')] }])
    assert.deepEqual(
      await checkRetraction('10.1/x', answer(200, m).fetch, signal),
      { state: 'clear' }
    );
});

test('not a Crossref DOI, or no answer, is not “clear”', async () => {
  assert.deepEqual(await checkRetraction('10.1/x', answer(404).fetch, signal), {
    state: 'unknown',
  });
  assert.deepEqual(await checkRetraction('10.1/x', answer(429).fetch, signal), {
    state: 'failed',
  });
  const down = async () => {
    throw new TypeError('offline');
  };
  assert.deepEqual(await checkRetraction('10.1/x', down, signal), {
    state: 'failed',
  });
  const html = async () => new Response('<html>');
  assert.deepEqual(await checkRetraction('10.1/x', html, signal), {
    state: 'failed',
  });
});

test('a title the publisher marked as retracted', () => {
  assert.ok(retractedInTitle('RETRACTED: A study of rats'));
  assert.ok(retractedInTitle('Retracted Article: A study'));
  assert.ok(retractedInTitle('[Withdrawn] A study'));
  assert.ok(!retractedInTitle('Retracted papers keep being cited'));
  assert.ok(!retractedInTitle('Withdrawn from society: a history'));
});
