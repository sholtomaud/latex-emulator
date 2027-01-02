import assert from 'node:assert';
import { describe, test } from 'node:test';
import { replaceText } from '../changes/changes.ts';
import { random } from './test-devices.ts';
import { diffLines, mergeText, textEdits } from './text-merge.ts';

const WORDS = [
  'alpha',
  'beta',
  'gamma',
  '\n',
  'delta.',
  '\\emph{x}',
  '',
  '\n\n',
];
function scramble(text: string, rnd: (n: number) => number, times: number) {
  let out = text;
  for (let i = 0; i < times; i++) {
    const at = rnd(out.length + 1);
    const cut = rnd(8);
    out = out.slice(0, at) + WORDS[rnd(WORDS.length)] + out.slice(at + cut);
  }
  return out;
}

describe('textEdits', () => {
  test('finds two small edits far apart in a long document', () => {
    const lines = Array.from({ length: 2000 }, (_, i) => `Line ${i} of it.`);
    const next = [...lines];
    next[3] += ' One.';
    next[1996] += ' Two.';
    const edits = textEdits(lines.join('\n'), next.join('\n'));
    assert.deepStrictEqual(
      edits.map((e) => e.text),
      [' One.', ' Two.']
    );
  });

  test('always makes the other text', () => {
    const rnd = random(1);
    for (let i = 0; i < 400; i++) {
      const a = scramble('one two\nthree four\n\nfive six\nseven', rnd, 6);
      const b = scramble(a, rnd, 1 + rnd(6));
      for (const unit of ['word', 'line'] as const)
        assert.strictEqual(replaceText(a, textEdits(a, b, unit)), b);
    }
  });

  test('gives up on lists with nothing in common', () => {
    const a = Array.from({ length: 1500 }, (_, i) => `a${i}`);
    const b = Array.from({ length: 1500 }, (_, i) => `b${i}`);
    assert.deepStrictEqual(diffLines(a, b), [{ a: [0, 1500], b: [0, 1500] }]);
  });
});

describe('mergeText', () => {
  const base = 'The cat sat on the mat.\n\nA second paragraph.\n';

  test('keeps edits made in different places', () => {
    const r = mergeText(
      base,
      base.replace('cat', 'dog'),
      base.replace('second', 'third')
    );
    assert.strictEqual(
      r.text,
      'The dog sat on the mat.\n\nA third paragraph.\n'
    );
    assert.deepStrictEqual(r.clashes, []);
  });

  test('takes the same edit once', () => {
    const both = base.replace('cat', 'dog');
    assert.strictEqual(mergeText(base, both, both).text, both);
  });

  test('keeps both of two insertions at one place', () => {
    const r = mergeText(base, `${base}One.\n`, `${base}Two.\n`);
    assert.strictEqual(r.text, `${base}One.\nTwo.\n`);
    assert.deepStrictEqual(r.clashes, []);
  });

  test('the same words changed twice is a clash, with the other wording', () => {
    const r = mergeText(
      base,
      base.replace('cat', 'dog'),
      base.replace('cat', 'bird')
    );
    assert.strictEqual(r.text, base.replace('cat', 'dog'));
    assert.deepStrictEqual(r.clashes, [
      { start: 4, end: 7, other: 'bird', kept: 'a' },
    ]);
  });

  test('a rewording is kept over a deletion, on either side', () => {
    const gone = base.replace('cat ', '');
    const dog = base.replace('cat', 'dog');
    for (const [a, b, kept] of [
      [gone, dog, 'b'],
      [dog, gone, 'a'],
    ] as const) {
      const r = mergeText(base, a, b);
      assert.match(r.text, /The dog/);
      assert.strictEqual(r.clashes[0].kept, kept);
    }
  });

  test('without a base, every difference is a clash and the rest is kept', () => {
    const r = mergeText(null, 'Same.\nOne.\nEnd.\n', 'Same.\nTwo.\nEnd.\n');
    assert.strictEqual(r.text, 'Same.\nOne.\nEnd.\n');
    assert.strictEqual(r.clashes[0].other, 'Two.\n');
  });

  test('says how each side becomes the merged text, for any edits', () => {
    const rnd = random(7);
    for (let i = 0; i < 1500; i++) {
      const b0 = scramble('one two three\nfour five\n\nsix seven\n', rnd, 4);
      const a = scramble(b0, rnd, rnd(4));
      const b = scramble(b0, rnd, rnd(4));
      for (const base of [b0, null]) {
        const r = mergeText(base, a, b);
        assert.strictEqual(replaceText(a, r.fromA), r.text);
        assert.strictEqual(replaceText(b, r.fromB), r.text);
        for (const c of r.clashes)
          assert.ok(c.start <= c.end && c.end <= r.text.length);
      }
      // One side unchanged: the other's text, exactly.
      assert.strictEqual(mergeText(b0, a, b0).text, a);
      assert.strictEqual(mergeText(b0, b0, b).text, b);
    }
  });

  test('is quick for long documents', () => {
    const lines = Array.from({ length: 2000 }, (_, i) => `Line ${i} of it.\n`);
    const edit = (n: number) =>
      lines.map((l, i) => (i % 50 === n ? `${l.trim()} More.\n` : l)).join('');
    const started = performance.now();
    const r = mergeText(lines.join(''), edit(1), edit(2));
    assert.strictEqual(r.clashes.length, 0);
    assert.ok(performance.now() - started < 1000);
  });
});
