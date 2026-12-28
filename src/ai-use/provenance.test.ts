import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  applyBlockEdits,
  letters,
  matchRuns,
  parseAiUseRecord,
  remaining,
} from './provenance.ts';
import type { AiBlock, Clip, Mark } from './provenance.ts';
import { replaceText } from '../changes/changes.ts';
import type { TextEdit } from '../changes/changes.ts';

const by = { provider: 'local' as const, model: 'm' };
const ai: Mark = { by, via: 'insert', id: 'a', at: 1 };

/** The text each block still has. */
const left = (blocks: AiBlock[], source: string) =>
  blocks.map((b) => b.spans.map((s) => source.slice(s.start, s.end)));

function run(
  source: string,
  steps: { edits: TextEdit[]; mark?: Mark }[],
  offered: Parameters<typeof applyBlockEdits>[3]['offered'] = undefined
) {
  let blocks: AiBlock[] = [];
  const clips: Clip[] = [];
  let n = 0;
  for (const { edits, mark } of steps) {
    blocks = applyBlockEdits(blocks, source, edits, {
      mark: mark ?? null,
      clips,
      offered,
      newMark: () => ({ id: `c${++n}`, at: 2 }),
    });
    source = replaceText(source, edits);
  }
  return { blocks, source };
}

const at = (source: string, find: string, text: string): TextEdit => {
  const start = source.indexOf(find);
  assert.ok(start >= 0, find);
  return { start, end: start + find.length, text };
};

describe('AI blocks through edits (ADR 0040)', () => {
  test('an inserted block keeps its text, model and range', () => {
    const { blocks, source } = run('One. Two.', [
      { edits: [{ start: 5, end: 5, text: 'New words. ' }], mark: ai },
    ]);
    assert.deepEqual(blocks[0], {
      id: 'a',
      at: 1,
      by,
      via: 'insert',
      text: 'New words. ',
      replaced: '',
      letters: 8,
      spans: [{ start: 5, end: 16 }],
    });
    assert.deepEqual(left(blocks, source), [['New words. ']]);
    assert.equal(remaining(blocks[0], source), 1);
  });

  test('the author’s words typed into it are not the model’s; deleted ones are gone', () => {
    const s = 'alpha beta gamma';
    const { blocks, source } = run('', [
      { edits: [{ start: 0, end: 0, text: s }], mark: ai },
      { edits: [{ start: 6, end: 6, text: 'my ' }] },
      { edits: [at('alpha my beta gamma', ' gamma', '')] },
      { edits: [{ start: 0, end: 0, text: 'So ' }] },
    ]);
    assert.equal(source, 'So alpha my beta');
    assert.deepEqual(left(blocks, source), [['alpha ', 'beta']]);
    assert.equal(remaining(blocks[0], source), 9 / 14);
  });

  test('of a replacement, only the words that differ are the model’s', () => {
    const { blocks, source } = run('Consistency is maintained by rules.', [
      {
        edits: [{ start: 15, end: 28, text: 'kept by' }],
        mark: { ...ai, via: 'edit' },
      },
    ]);
    assert.equal(source, 'Consistency is kept by rules.');
    assert.deepEqual(left(blocks, source), [['kept']]);
    assert.equal(blocks[0].replaced, 'maintained');
    assert.equal(blocks[0].text, 'kept');
  });

  test('an edit that only deletes is recorded, with nothing to remain', () => {
    const { blocks, source } = run('very good', [
      { edits: [{ start: 0, end: 5, text: '' }], mark: ai },
    ]);
    assert.equal(blocks[0].replaced, 'very ');
    assert.equal(blocks[0].letters, 0);
    assert.equal(remaining(blocks[0], source), null);
  });

  test('an edit that changes nothing leaves no block', () => {
    const { blocks } = run('same', [
      { edits: [{ start: 0, end: 4, text: 'same' }], mark: ai },
    ]);
    assert.deepEqual(blocks, []);
  });

  test('several edits at once are one block', () => {
    const { blocks, source } = run('a b c', [
      {
        edits: [
          { start: 0, end: 1, text: 'xx' },
          { start: 4, end: 5, text: 'yy' },
        ],
        mark: ai,
      },
    ]);
    assert.equal(blocks.length, 1);
    assert.deepEqual(left(blocks, source), [['xx', 'yy']]);
    assert.equal(blocks[0].text, 'xx b yy');
  });

  test('cut and pasted elsewhere, it is still the model’s', () => {
    const s = 'A sentence that the model wrote.';
    const { blocks, source } = run('Mine. ', [
      { edits: [{ start: 6, end: 6, text: s }], mark: ai },
      { edits: [{ start: 0, end: 6 + s.length, text: '' }] },
      { edits: [{ start: 0, end: 0, text: `Mine. ${s}` }] },
    ]);
    assert.deepEqual(left(blocks, source), [[s]]);
  });

  test('dragged in one step, and copied within the document', () => {
    const s = 'A sentence that the model wrote.';
    const drag = run(' End', [
      { edits: [{ start: 0, end: 0, text: s }], mark: ai },
      {
        edits: [
          { start: 0, end: s.length, text: '' },
          { start: s.length + 4, end: s.length + 4, text: s },
        ],
      },
    ]);
    assert.equal(drag.source, ` End${s}`);
    assert.deepEqual(left(drag.blocks, drag.source), [[s]]);
    const copy = run('', [
      { edits: [{ start: 0, end: 0, text: s }], mark: ai },
      { edits: [{ start: 0, end: 0, text: s }] },
    ]);
    assert.deepEqual(left(copy.blocks, copy.source), [[s, s]]);
    assert.equal(remaining(copy.blocks[0], copy.source), 1); // never above all
  });

  test('text copied from the chat and pasted is found, in part or whole', () => {
    const reply =
      'Try this:\nEnergy flows through every system and degrades as it goes.';
    const { blocks, source } = run(
      'X ',
      [
        {
          edits: [
            {
              start: 2,
              end: 2,
              text: 'I say energy flows through every system and degrades as it goes. Yes.',
            },
          ],
        },
      ],
      () => [
        { text: 'something else', by: null },
        { text: reply, by },
      ]
    );
    assert.equal(blocks[0].via, 'copied');
    assert.deepEqual(blocks[0].by, by);
    assert.deepEqual(left(blocks, source), [
      ['nergy flows through every system and degrades as it goes.'],
    ]);
  });

  test('the author’s own text moved around is not taken for the chat’s', () => {
    const own = 'My own sentence, which the assistant quoted back to me.';
    const { blocks } = run(
      own,
      [
        { edits: [{ start: 0, end: own.length, text: '' }] },
        { edits: [{ start: 0, end: 0, text: own }] },
      ],
      () => [{ text: `You wrote: ${own}`, by }]
    );
    assert.deepEqual(blocks, []);
  });
});

test('letters counts letters and digits of any script', () => {
  assert.equal(letters('Ünï 42, \\{}'), 5);
});

test('matchRuns finds the longest shared runs', () => {
  assert.deepEqual(matchRuns('xxabcdefyy abcdef', 'abcdef', 4), [
    { start: 2, end: 8 },
    { start: 11, end: 17 },
  ]);
  assert.deepEqual(matchRuns('abc', 'abc', 4), []);
  // The longer of two places it could come from.
  assert.deepEqual(matchRuns('abcdef', 'abcd-abcdef', 4), [
    { start: 0, end: 6 },
  ]);
});

describe('records from storage or a backup', () => {
  const block = {
    id: 'a',
    at: 1,
    by,
    via: 'insert',
    text: 'New',
    replaced: '',
    letters: 3,
    spans: [{ start: 0, end: 3 }],
  };
  const record = {
    documentId: 'd',
    source: 'New text',
    since: 1,
    updatedAt: 2,
    blocks: [block],
    versions: [{ id: 'v', spans: { a: [{ start: 0, end: 3 }] } }],
  };
  test('a good one comes back as it was', () => {
    assert.deepEqual(parseAiUseRecord(record), record);
    const byAgent = {
      ...record,
      blocks: [{ ...block, by: { provider: 'agent', model: 'Claude Code' } }],
    };
    assert.deepEqual(parseAiUseRecord(byAgent), byAgent);
    assert.deepEqual(
      parseAiUseRecord({ ...record, blocks: [{ ...block, by: null }] })!
        .blocks[0].by,
      null
    );
  });
  test('malformed blocks, ranges and versions are dropped', () => {
    const r = parseAiUseRecord({
      ...record,
      blocks: [
        { ...block, via: 'magic' },
        { ...block, id: 7 },
        { ...block, text: 7 },
        { ...block, by: { provider: 'evil', model: 'x' } },
        {
          ...block,
          spans: [
            { start: 0, end: 2 },
            { start: 1, end: 3 },
            { start: 5, end: 99 },
            'x',
          ],
        },
        null,
      ],
      versions: [null, { id: 1 }, { id: 'v', spans: { a: 'x' } }],
    })!;
    assert.equal(r.blocks.length, 2);
    assert.equal(r.blocks[0].by, null);
    assert.deepEqual(r.blocks[1].spans, [{ start: 0, end: 2 }]);
    assert.deepEqual(r.versions, [{ id: 'v', spans: { a: [] } }]);
  });
  test('anything else is refused', () => {
    for (const bad of [
      null,
      {},
      { ...record, source: 1 },
      { ...record, since: 'x' },
      { ...record, blocks: {} },
      { ...record, versions: 3 },
    ])
      assert.equal(parseAiUseRecord(bad), null);
  });
});
