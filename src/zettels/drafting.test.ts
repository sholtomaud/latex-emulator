import { describe, it } from 'node:test';
import assert from 'node:assert';
import { MATERIAL_CHARS, materialText, parseDrafts } from './drafting.ts';

const WORK = {
  key: 'ABCD2345',
  title: 'Environmental Accounting',
  creators: ['Odum, Howard T.', 'Odum, E. C.'],
  year: '1996',
  abstract: 'Emergy is a measure of   real wealth.',
  annotations: [
    { text: 'All energy is not equal', comment: 'key claim', pageLabel: '4' },
    { text: '', comment: 'Compare 1973', pageLabel: '' },
  ],
  notes: ['My own view: prices miss nature’s work.'],
};
const TEXT = materialText(WORK)!;
const good = {
  title: 'Prices miss the work of nature',
  body: 'Money pays people, not ecosystems.',
  quote: "prices miss nature's work",
};
const parse = (drafts: unknown) =>
  parseDrafts(JSON.stringify({ drafts }), TEXT);

describe('what the model reads', () => {
  it('is the work and all that is held on it', () => {
    assert.strictEqual(
      TEXT,
      `Work: Environmental Accounting
By: Odum, Howard T.; Odum, E. C.
Year: 1996

Abstract:
Emergy is a measure of real wealth.

The reader’s notes:
My own view: prices miss nature’s work.

What the reader marked:
- p. 4: “All energy is not equal” (reader’s comment: key claim)
- (reader’s comment: Compare 1973)`
    );
  });
  it('is cut to a small model’s size, and null when there is nothing', () => {
    const long = materialText({ ...WORK, notes: ['word '.repeat(9000)] })!;
    assert.strictEqual(long.length, MATERIAL_CHARS);
    assert.strictEqual(
      materialText({ ...WORK, abstract: ' ', annotations: [], notes: [] }),
      null
    );
  });
});

describe('what is made of its answer', () => {
  it('keeps a claim whose words are in the material, however it is quoted', () => {
    assert.deepStrictEqual(parse([good]), [good]);
    assert.strictEqual(
      parse([{ ...good, quote: 'EMERGY is a measure\nof real wealth.' }])!
        .length,
      1
    );
  });
  it('drops one that quotes nothing, or words that aren’t there', () => {
    assert.deepStrictEqual(
      parse([
        { ...good, quote: 'Nature is worth nothing at all' },
        { ...good, quote: 'is' },
        { title: good.title, body: good.body },
        { ...good, title: ' ' },
        { ...good, body: '' },
        { ...good, title: 'x'.repeat(400) },
        null,
      ]),
      []
    );
  });
  it('takes three at most, and says when it isn’t the JSON asked for', () => {
    assert.strictEqual(parse([good, good, good, good])!.length, 3);
    assert.strictEqual(parseDrafts('Sure! Here they are.', TEXT), null);
    assert.strictEqual(parse('x'), null);
    assert.strictEqual(
      parseDrafts('```json\n{"drafts": []}\n```', TEXT)!.length,
      0
    );
  });
});
