import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { SubmissionPass, isOf, leftToDo, linesAt } from './submission-pass.ts';
import type { AreaResult, PassDeps, PassLine } from './submission-pass.ts';
import { AREA_IDS } from './plan.ts';
import type { AreaId, PassPlan } from './plan.ts';

function make(over: Partial<PassDeps> = {}) {
  const ran: [AreaId, PassPlan['sections']][] = [];
  const asked: string[] = [];
  const pass = new SubmissionPass({
    documentId: () => 'd',
    sections: () => ['section 1, “A”'],
    problem: () => null,
    plan: async (instruction) => {
      asked.push(instruction);
      return { areas: ['grammar', 'references'], sections: [0] };
    },
    check: async (area, plan) => {
      ran.push([area, plan.sections]);
      return { summary: `${area} done` };
    },
    ...over,
  });
  const state = () => pass.store.getState();
  const line = (area: AreaId) => state().lines.find((l) => l.area === area)!;
  return { pass, ran, asked, state, line };
}

describe('SubmissionPass', () => {
  test('runs what the instruction asks for, and says how it was understood', async () => {
    const t = make();
    await t.pass.run('Clean up section 1 and the references');
    assert.deepEqual(t.asked, ['Clean up section 1 and the references']);
    // References first: the keys are put right before the wording is read.
    assert.deepEqual(t.ran, [
      ['references', [0]],
      ['grammar', [0]],
    ]);
    assert.equal(
      t.state().understood,
      'Grammar and tense, References. Grammar and tense only in section 1, “A”, the rest in the whole document.'
    );
    assert.deepEqual(
      t.state().lines.map((l) => [l.area, l.state, l.summary]),
      [
        ['grammar', 'done', 'grammar done'],
        ['references', 'done', 'references done'],
      ]
    );
    assert.equal(t.state().running, false);
  });

  test('without an instruction, or a model to read it, checks everything', async () => {
    const t = make();
    await t.pass.run('  ');
    assert.deepEqual(t.asked, []);
    assert.equal(t.ran.length, AREA_IDS.length);
    assert.equal(t.ran.at(-1)![0], 'formatting');
    const none = make({ problem: () => 'No model.' });
    await none.pass.run('Section 1 only');
    assert.match(none.state().understood, /the instruction can’t be read/);
    assert.equal(none.ran.length, AREA_IDS.length);
    const broken = make({
      plan: async () => {
        throw new Error('HTTP 500');
      },
    });
    await broken.pass.run('Section 1 only');
    assert.match(
      broken.state().understood,
      /couldn’t read the instruction: HTTP 500/
    );
  });

  test('an area that can’t run or fails doesn’t stop the others', async () => {
    const t = make({
      check: async (area): Promise<AreaResult> => {
        if (area === 'references') throw 'offline.';
        if (area === 'grammar') return { summary: 'No model.', skipped: true };
        return { summary: 'ok' };
      },
    });
    await t.pass.run('');
    assert.equal(t.line('references').summary, 'Stopped: offline.');
    assert.equal(t.line('references').state, 'stopped');
    assert.equal(t.line('grammar').state, 'skipped');
    assert.equal(t.line('formatting').state, 'done');
  });

  test('Stop leaves what was done and says what wasn’t checked', async () => {
    const t = make({
      check: async (_area, _plan, signal) => {
        t.pass.stop();
        // A second run while this one is on does nothing.
        await t.pass.run('');
        assert.ok(signal.aborted);
        return { summary: 'Stopped early.' };
      },
    });
    await t.pass.run('');
    assert.equal(t.line('references').summary, 'Stopped early.');
    assert.equal(t.line('formatting').summary, 'Not checked.');
    assert.ok(t.state().lines.every((l) => l.state === 'stopped'));
    const early = make({
      plan: async () => {
        early.pass.stop();
        throw new Error('aborted');
      },
    });
    await early.pass.run('Anything');
    assert.deepEqual(
      [early.state().understood, early.state().running],
      ['Stopped.', false]
    );
  });

  test('opening another document clears the card, and the run says nothing more', async () => {
    const t = make({
      check: async () => {
        t.pass.documentChanged('d');
        assert.equal(t.state().running, true);
        t.pass.documentChanged('e');
        return { summary: 'late' };
      },
    });
    await t.pass.run('');
    assert.deepEqual(t.state(), { running: false, understood: '', lines: [] });
  });

  test('an item that was dealt with goes', async () => {
    const item = { text: 'a' };
    const t = make({
      check: async (area) => ({
        summary: '',
        ...(area === 'references' ? { items: [item, { text: 'b' }] } : {}),
      }),
    });
    await t.pass.run('');
    t.pass.settled('references', item);
    t.pass.settled('grammar', item);
    assert.deepEqual(t.line('references').items, [{ text: 'b' }]);
  });
});

test('changes and comments belong to the area whose check wrote them', () => {
  assert.ok(isOf('grammar', 'House style: write it out.'));
  assert.ok(isOf('references', 'Retraction check (lee): this work…'));
  assert.ok(!isOf('references', 'Clarity: unclear.'));
  assert.ok(!isOf('grammar', 'A note about Grammar: hm'));
  assert.ok(!isOf('grammar', undefined));
});

test('the last line says what is left', () => {
  const line = (over: Partial<PassLine> = {}): PassLine => ({
    area: 'grammar',
    state: 'done',
    summary: '',
    ...over,
  });
  assert.match(leftToDo([line()], 0, 0), /^Nothing found that is left to do/);
  assert.equal(
    leftToDo([line({ items: [{ text: 'a' }] })], 1, 2),
    'Left to do: 1 change to accept or reject, 2 comments to answer, 1 other thing to look at.'
  );
  assert.match(
    leftToDo([line({ state: 'skipped' })], 2, 0),
    /2 changes to accept or reject\. 1 area wasn’t checked\.$/
  );
  assert.match(
    leftToDo([line({ state: 'skipped' }), line({ state: 'stopped' })], 0, 0),
    /2 areas weren’t checked\.$/
  );
});

test('the chat gets the whole lines around a change', () => {
  const source = 'one\ntwo three\nfour';
  assert.deepEqual(linesAt(source, { start: 8, end: 11 }), {
    text: 'two three',
    startLine: 2,
    endLine: 2,
  });
  assert.deepEqual(linesAt(source, { start: 0, end: source.length }), {
    text: source,
    startLine: 1,
    endLine: 3,
  });
});
