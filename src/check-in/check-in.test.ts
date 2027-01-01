import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  budgetLine,
  current,
  mostTokens,
  parseLedger,
  reserve,
  settle,
} from './budget.ts';
import { MAX_BYTES, digest, parseAdvice } from './digest.ts';
import { isMeaningful, progress, progressLines, snapshot } from './progress.ts';
import type { Look } from './progress.ts';
import { UsageMeter } from './usage.ts';
import type { FocusItem } from '../focus/focus.ts';

const item = (key: string, title = key): FocusItem => ({
  key,
  kind: 'question',
  title,
  why: 'Only you can answer this.',
  range: null,
  place: 'Methods',
});
const para = (word: string) => `${`${word} `.repeat(20)}\n\n`;
const look = (more: Partial<Look> = {}): Look => ({
  source: `\\begin{document}\n${para('alpha')}${para('bravo')}\\end{document}`,
  words: 40,
  sections: ['Methods', 'Results'],
  unwritten: ['Results'],
  errors: 0,
  items: [item('a'), item('b')],
  ...more,
});
const since = (a: Partial<Look>, b: Partial<Look>) =>
  progress(snapshot(look(a)), snapshot(look(b)));
const jan = new Date(2027, 0, 15);

test('nothing changed is not meaningful, nor is moving or a typo', () => {
  const none = since({}, {});
  assert.equal(isMeaningful(none), false);
  assert.deepEqual(progressLines(none), []);
  const moved = `\\begin{document}\n${para('bravo')}${para('alpha')}\\end{document}`;
  assert.equal(since({}, { source: moved }).paragraphs, 0);
  const typo = since({}, { source: look().source.replace('alpha', 'alfa') });
  assert.equal(typo.paragraphs, 1);
  assert.equal(isMeaningful(typo), false);
  assert.deepEqual(progressLines(typo), ['1 paragraph reworded']);
});

test('writing, new headings and answers are meaningful', () => {
  const p = since(
    { errors: 2 },
    {
      words: 1240,
      sections: ['Methods', 'Results', 'Limits'],
      unwritten: ['Limits'],
      items: [item('b'), item('c')],
      errors: 1,
    }
  );
  assert.ok(isMeaningful(p));
  assert.deepEqual(progressLines(p), [
    '1,200 words added',
    'New: “Limits”',
    'Now has text: “Results”',
    '1 settled',
    '1 new for you to answer',
    '1 error fewer',
  ]);
  const cut = since({}, { words: 39, sections: ['Methods'], unwritten: [] });
  assert.deepEqual(cut.written, []);
  assert.deepEqual(progressLines(cut), ['1 word fewer', 'Removed: “Results”']);
});

test('a snapshot holds none of the text', () => {
  assert.ok(!JSON.stringify(snapshot(look())).includes('alpha'));
});

test('a request is refused when it could go over the limit', () => {
  const l = { limit: 1000, month: '2027-01', used: 400 };
  assert.equal(reserve(l, 601, jan), null);
  const held = reserve(l, 600, jan)!;
  assert.equal(held.used, 1000);
  assert.equal(settle(held, 600, 150, '2027-01').used, 550);
  // Given back only to the month it was taken from.
  assert.deepEqual(settle(held, 600, 150, '2026-12'), held);
  assert.equal(reserve({ ...l, limit: 0, used: 0 }, 1, jan), null);
});

test('the count starts again each month', () => {
  const l = { limit: 1000, month: '2026-12', used: 990 };
  assert.deepEqual(current(l, jan), { limit: 1000, month: '2027-01', used: 0 });
  assert.equal(
    budgetLine({ ...l, month: '2027-01' }, jan),
    '990 of 1,000 tokens used. Starts again on 1 February.'
  );
  assert.match(budgetLine({ ...l, limit: 0 }, jan), /limit is 0/);
});

test('an unreadable ledger allows nothing', () => {
  assert.equal(parseLedger(null, jan).limit, 100_000);
  for (const bad of ['', 'null', '{"limit":-1,"used":0,"month":"2027-01"}'])
    assert.equal(parseLedger(bad, jan).limit, 0);
  const l = { limit: 5, month: '2027-01', used: 2 };
  assert.deepEqual(parseLedger(JSON.stringify(l), jan), l);
});

test('the most a request can use counts bytes, not letters', () => {
  assert.equal(mostTokens(['ab', '漢'], 500), 100 + 2 + 3 + 500);
});

test('usage is read from Claude’s stream and from a last chunk', () => {
  const claude = new UsageMeter();
  claude.feed(
    '{"type":"message_start","message":{"usage":{"input_tokens":25,"cache_read_input_tokens":10,"output_tokens":1}}}'
  );
  claude.feed('{"type":"content_block_delta","delta":{"text":"x"}}');
  claude.feed('{"type":"message_delta","usage":{"output_tokens":15}}');
  assert.equal(claude.total(), 50);
  const openai = new UsageMeter();
  openai.feed('{"choices":[],"usage":null}');
  assert.equal(openai.total(), null);
  openai.feed(
    '{"usage":{"prompt_tokens":30,"completion_tokens":12,"total_tokens":42}}'
  );
  openai.feed('[DONE]');
  openai.feed('[]');
  assert.equal(openai.total(), 42);
});

test('the digest has headings and the list, and no paragraph', () => {
  const d = digest(look(), since({}, { words: 50 }), 3000);
  assert.deepEqual(JSON.parse(d.text), {
    words: 40,
    goal: 3000,
    headings: [{ title: 'Methods' }, { title: 'Results', empty: true }],
    changed: ['10 words added'],
    waiting: [
      { id: 1, kind: 'question', what: 'a', in: 'Methods' },
      { id: 2, kind: 'question', what: 'b', in: 'Methods' },
    ],
  });
  assert.deepEqual(d.keys, ['a', 'b']);
});

test('the digest is never over its size, whatever the document', () => {
  const d = digest(
    look({
      sections: Array.from({ length: 300 }, () => '漢'.repeat(200)),
      items: Array.from({ length: 50 }, (_, i) => ({
        ...item(`${i}`, '漢'.repeat(300)),
        place: '',
      })),
    }),
    null,
    null
  );
  assert.ok(new TextEncoder().encode(d.text).length <= MAX_BYTES);
  assert.equal(JSON.parse(d.text).waiting.length, d.keys.length);
  assert.ok(d.keys.length >= 3);
});

test('advice names only what is on the list', () => {
  const reply =
    'Here: {"focus":[{"id":2,"why":" First\\n this "},{"id":9,"why":"x"},{"id":2,"why":"again"},null,{"id":1}],"note":"Going well."}';
  assert.deepEqual(parseAdvice(reply, ['a', 'b']), {
    order: ['b', 'a'],
    why: { b: 'First this', a: '' },
    note: 'Going well.',
  });
  for (const bad of ['', 'no', '{oops}', '{"focus":1}', '{"focus":[{"id":7}]}'])
    assert.equal(parseAdvice(bad, ['a']), null);
});
