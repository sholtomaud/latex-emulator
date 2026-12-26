import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  applyEdits,
  baseText,
  describeChanges,
  groupChanges,
  parseChangeRecord,
  rejectChanges,
  replaceText,
} from './changes.ts';
import type { By, Change, TextEdit } from './changes.ts';

let n = 0;
const you = (): By => ({ author: 'you', at: 1, newId: () => `c${++n}` });
const assistant = (group: string): By => ({
  author: 'assistant',
  at: 2,
  group,
  note: 'clearer',
  newId: () => `c${++n}`,
});

/** A text with its changes, edited step by step. */
class Doc {
  source: string;
  changes: Change[] = [];
  constructor(source: string) {
    this.source = source;
  }
  edit(edits: TextEdit[], by: By | null) {
    this.changes = applyEdits(this.changes, this.source, edits, by);
    this.source = replaceText(this.source, edits);
    return this;
  }
  /** Replace the first `find` with `text`. */
  sub(find: string, text: string, by: By | null = you()) {
    const start = this.source.indexOf(find);
    assert.ok(start >= 0, find);
    return this.edit([{ start, end: start + find.length, text }], by);
  }
  at(offset: number, text: string, by: By | null = you()) {
    return this.edit([{ start: offset, end: offset, text }], by);
  }
  get shown() {
    return this.changes.map((c) => [
      c.old,
      this.source.slice(c.start, c.end),
      c.author,
    ]);
  }
  get base() {
    return baseText(this.source, this.changes);
  }
}

describe('applyEdits, tracked', () => {
  test('typing letter by letter is one insertion', () => {
    const d = new Doc('a b');
    for (const [i, ch] of [...'new '].entries()) d.at(2 + i, ch);
    assert.equal(d.source, 'a new b');
    assert.deepEqual(d.shown, [['', 'new ', 'you']]);
    assert.equal(d.base, 'a b');
  });

  test('backspacing letter by letter is one deletion', () => {
    const d = new Doc('one two three');
    for (let i = 7; i > 3; i--)
      d.edit([{ start: i - 1, end: i, text: '' }], you());
    assert.equal(d.source, 'one three');
    assert.deepEqual(d.shown, [[' two', '', 'you']]);
    assert.equal(d.base, 'one two three');
  });

  test('typing over a word is one replacement', () => {
    const d = new Doc('the currency of systems');
    d.sub('currency', 'm');
    d.at(5, 'emory');
    assert.deepEqual(d.shown, [['currency', 'memory', 'you']]);
  });

  test('deleting your own insertion leaves nothing', () => {
    const d = new Doc('a b').at(2, 'new ').sub('new ', '');
    assert.deepEqual(d.changes, []);
  });

  test('typing a deleted word back leaves nothing', () => {
    const d = new Doc('a word b').sub('word', '').at(2, 'word');
    assert.deepEqual(d.changes, []);
  });

  test('a deletion across an insertion keeps only what was there before', () => {
    const d = new Doc('one two').at(4, 'and ').sub('ne and tw', '');
    assert.equal(d.source, 'oo');
    assert.deepEqual(d.shown, [['ne tw', '', 'you']]);
  });

  test('a pasted rewrite marks only the changed words', () => {
    const d = new Doc('The cat sat on the mat today.');
    d.edit(
      [{ start: 0, end: 29, text: 'The dog sat on the mat yesterday.' }],
      you()
    );
    assert.deepEqual(d.shown, [
      ['cat', 'dog', 'you'],
      ['today', 'yesterday', 'you'],
    ]);
  });

  test('several cursors at once', () => {
    const d = new Doc('a a');
    d.edit(
      [
        { start: 2, end: 3, text: 'bb' },
        { start: 0, end: 1, text: 'bb' },
      ],
      you()
    );
    assert.equal(d.source, 'bb bb');
    assert.equal(d.base, 'a a');
    assert.equal(d.changes.length, 2);
  });

  test('an edit inside the assistant’s suggestion leaves it the assistant’s', () => {
    const d = new Doc('It was good.').sub(
      'good',
      'very strong',
      assistant('g')
    );
    d.sub('ery', 'ery very');
    assert.deepEqual(d.shown, [['good', 'very very strong', 'assistant']]);
    assert.equal(d.changes[0].note, 'clearer');
  });

  test('typing next to the assistant’s suggestion is your own change', () => {
    const d = new Doc('It was good.').sub('good', 'strong', assistant('g'));
    d.at(d.source.indexOf('.'), ' indeed');
    assert.deepEqual(d.shown, [
      ['good', 'strong', 'assistant'],
      ['', ' indeed', 'you'],
    ]);
  });

  test('an edit across the assistant’s suggestion and more is yours', () => {
    const d = new Doc('It was good.').sub('good', 'strong', assistant('g'));
    d.sub('was strong', 'is');
    assert.deepEqual(d.shown, [['was good', 'is', 'you']]);
  });
});

describe('applyEdits, not tracked', () => {
  test('changes move with the text and lose what is deleted', () => {
    const d = new Doc('one two three').sub('two', 'TWO');
    d.at(0, '>> ', null);
    assert.deepEqual(d.shown, [['two', 'TWO', 'you']]);
    d.sub('TWO three', 'x', null);
    assert.deepEqual(d.shown, [['two', '', 'you']]);
  });

  test('an insertion whose text is deleted goes', () => {
    const d = new Doc('one three').at(4, 'two ');
    d.sub('two ', '', null);
    assert.deepEqual(d.changes, []);
  });

  test('typing at a change’s edge stays outside it', () => {
    const d = new Doc('one two').sub('two', 'TWO').at(7, '!', null);
    assert.deepEqual(d.shown, [['two', 'TWO', 'you']]);
  });
});

describe('any run of edits', () => {
  test('tracked edits keep the original recoverable; changes never overlap', () => {
    let seed = 11;
    const rnd = (m: number) =>
      (seed = (seed * 1103515245 + 12345) & 0x7fffffff) % m;
    for (let run = 0; run < 300; run++) {
      const original = 'alpha beta gamma delta';
      const d = new Doc(original);
      for (let i = 0; i < 12; i++) {
        const start = rnd(d.source.length + 1);
        const end = Math.min(d.source.length, start + rnd(6));
        const text = ['', 'x', 'yz ', ' beta'][rnd(4)];
        d.edit(
          [{ start, end, text }],
          rnd(3) ? you() : assistant(`g${run}-${i}`)
        );
        assert.equal(d.base, original);
        let last = 0;
        for (const c of d.changes) {
          assert.ok(c.start >= last && c.end >= c.start);
          assert.ok(c.end <= d.source.length);
          last = c.end;
        }
      }
      const all = rejectChanges(d.changes, () => true).edits;
      assert.equal(replaceText(d.source, all), original);
    }
  });
});

describe('rejecting', () => {
  test('one change puts its old text back and leaves the others', () => {
    const d = new Doc('a b c').sub('a', 'A').sub('c', 'C');
    const { edits } = rejectChanges(d.changes, (c) => c.old === 'c');
    assert.equal(replaceText(d.source, edits), 'A b c');
  });
});

describe('groupChanges and describeChanges', () => {
  test('one suggestion with two edits is one entry', () => {
    const d = new Doc('The cat sat on the mat today.');
    d.edit(
      [{ start: 0, end: 29, text: 'The dog sat on the mat yesterday.' }],
      assistant('g')
    );
    const groups = groupChanges(d.changes);
    assert.equal(groups.length, 1);
    assert.equal(groups[0].id, 'g');
    assert.deepEqual(describeChanges(groups[0], d.source), [
      { kind: 'replaced', old: 'cat', text: 'dog' },
      { kind: 'replaced', old: 'today', text: 'yesterday' },
    ]);
  });

  test('kinds', () => {
    const d = new Doc('one two three').at(0, 'zero ').sub(' three', '');
    assert.deepEqual(
      groupChanges(d.changes).flatMap((g) => describeChanges(g, d.source)),
      [
        { kind: 'inserted', old: '', text: 'zero ' },
        { kind: 'deleted', old: ' three', text: '' },
      ]
    );
  });
});

describe('parseChangeRecord', () => {
  const change = {
    id: 'c',
    group: 'c',
    start: 0,
    end: 1,
    old: 'b',
    author: 'you',
    at: 1,
  };
  const record = {
    documentId: 'd',
    source: 'a',
    tracking: true,
    changes: [change],
    updatedAt: 3,
  };

  test('a good record comes back whole', () => {
    assert.deepEqual(parseChangeRecord(record), record);
    const noted = { ...record, changes: [{ ...change, note: 'why' }] };
    assert.deepEqual(parseChangeRecord(noted), noted);
  });

  test('malformed records and changes are refused', () => {
    for (const bad of [
      null,
      [],
      {},
      { ...record, source: 1 },
      { ...record, updatedAt: 'x' },
      { ...record, changes: 1 },
    ])
      assert.equal(parseChangeRecord(bad), null);
    for (const bad of [
      null,
      { ...change, id: 1 },
      { ...change, group: 1 },
      { ...change, old: 1 },
      { ...change, author: 'x' },
      { ...change, at: 'x' },
      { ...change, note: 1 },
      { ...change, start: -1 },
      { ...change, start: 0.5 },
      { ...change, end: 9 },
      { ...change, start: 1, end: 0 },
    ])
      assert.deepEqual(
        parseChangeRecord({ ...record, changes: [bad] })?.changes,
        []
      );
  });

  test('of overlapping changes the first is kept', () => {
    const two = { ...change, id: 'd', group: 'd' };
    assert.equal(
      parseChangeRecord({ ...record, changes: [change, two] })?.changes.length,
      1
    );
  });
});
