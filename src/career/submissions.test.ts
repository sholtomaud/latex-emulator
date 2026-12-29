import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { MemoryCareer, Papers } from './papers.ts';
import {
  byUrgency,
  current,
  dayText,
  dueText,
  groupOf,
  isDay,
  newPaper,
  nextStates,
  parsePaper,
  record,
  round,
  sinceText,
  today,
  undo,
  venueIdeas,
} from './submissions.ts';
import type { PaperRecord, State } from './submissions.ts';

/** A paper that all this happened to, a day apart. */
function after(...states: [State, string?][]): PaperRecord {
  return states.reduce(
    (p, [state, venue], i) => {
      const step = { state, on: `2026-01-${10 + i}`, version: '1.0.0' };
      const r = record(p, step, venue ?? '');
      assert.ok(r.ok, `${state}: ${r.ok ? '' : r.message}`);
      return r.paper;
    },
    newPaper('d', 'Light')
  );
}
const refused = (p: PaperRecord, state: State, on: string, venue = 'J') => {
  const r = record(p, { state, on, version: '' }, venue);
  return r.ok ? '' : r.message;
};

describe('a paper’s way', () => {
  test('sent, revised, rejected, sent elsewhere, published', () => {
    const p = after(
      ['submitted', ' First  Journal '],
      ['review'],
      ['revise'],
      ['resubmitted'],
      ['revise'],
      ['rejected']
    );
    assert.equal(p.submissions[0].venue, 'First Journal');
    assert.equal(round(p), 2);
    // Only what sends a version keeps one.
    assert.deepEqual(
      p.submissions[0].steps.map((s) => s.version),
      ['1.0.0', '', '', '1.0.0', '', '']
    );
    const next = record(
      { ...p, next: ['second', 'Third'], due: '2026-02-01', dueFor: 'x' },
      { state: 'submitted', on: '2026-02-01', version: '' },
      'Second'
    );
    assert.ok(next.ok);
    assert.deepEqual(current(next.paper), {
      state: 'submitted',
      venue: 'Second',
      since: '2026-02-01',
    });
    assert.deepEqual(next.paper.next, ['Third']);
    assert.equal(next.paper.due, '');
    assert.equal(round(next.paper), 0);
    assert.deepEqual(undo(next.paper).submissions, p.submissions);
    assert.equal(current(undo(p)).state, 'revise');
  });

  test('what can’t have happened is refused', () => {
    const draft = newPaper('d', 'Light');
    assert.deepEqual(nextStates(draft), ['submitted']);
    assert.match(refused(draft, 'accepted', '2026-01-01'), /can’t come next/);
    assert.match(refused(draft, 'submitted', ''), /Choose the day/);
    assert.match(refused(draft, 'submitted', '2026-01-01', ' '), /where/);
    assert.match(
      refused(after(['submitted', 'J']), 'review', '2026-01-09'),
      /before the last entry, 10 Jan 2026/
    );
    assert.equal(undo(draft), draft);
    assert.deepEqual(
      nextStates(after(['submitted', 'J'], ['accepted'], ['published'])),
      []
    );
    assert.equal(round(draft), 0);
  });

  test('whose move it is', () => {
    const sent = after(['submitted', 'J']);
    assert.equal(groupOf(newPaper('d', 'x')), 'drafting');
    assert.equal(groupOf(sent), 'them');
    assert.equal(groupOf({ ...sent, due: '2026-02-01' }), 'you');
    assert.equal(groupOf(after(['submitted', 'J'], ['rejected'])), 'you');
    assert.equal(groupOf(after(['submitted', 'J'], ['revise'])), 'you');
    assert.equal(groupOf(after(['submitted', 'J'], ['accepted'])), 'them');
    assert.equal(groupOf(after(['submitted', 'J'], ['withdrawn'])), 'done');
    const [a, b, c] = [
      { ...sent, id: 'a', updatedAt: 1 },
      { ...sent, id: 'b', updatedAt: 2 },
      { ...sent, id: 'c', due: '2026-02-01' },
    ];
    assert.deepEqual(
      byUrgency([a, b, c]).map((p) => p.id),
      ['c', 'b', 'a']
    );
  });
});

test('where to send it next: the author’s list, then the journals cited', () => {
  const bib = [
    ['a', '{Plant} Letters'],
    ['b', 'Green'],
    ['c', 'Green'],
    ['d', 'arXiv preprint arXiv:1'],
    ['e', ''],
    ['f', 'Not cited'],
    ['g', 'Tried'],
  ]
    .map(([k, j]) => `@article{${k}, title={T}, journal={${j}}}`)
    .join('\n');
  const p = { ...after(['submitted', 'tried'], ['rejected']), next: ['Mine'] };
  const source = String.raw`\begin{document}\cite{a,b,c,d,e,g}\bibliography{refs,gone}\end{document}`;
  assert.deepEqual(venueIdeas(p, source, { refs: bib }), [
    { venue: 'Mine', cited: 0 },
    { venue: 'Green', cited: 2 },
    { venue: 'Plant Letters', cited: 1 },
  ]);
  const all = source.replace('a,b,c,d,e,g', 'a').replace('cite', 'nocite');
  assert.equal(
    venueIdeas(p, all.replace('{a}', '{*}'), { refs: bib }).length,
    4
  );
});

test('days, as the author reads them', () => {
  assert.equal(isDay('2026-02-30'), false);
  assert.equal(isDay('tomorrow'), false);
  assert.equal(isDay('2026-13-01'), false);
  assert.equal(isDay('2028-02-29'), true);
  assert.equal(today(new Date(2026, 0, 5)), '2026-01-05');
  assert.equal(dayText('2026-01-05'), '5 Jan 2026');
  const now = '2026-01-05';
  assert.deepEqual(
    ['2026-01-05', '2026-01-06', '2026-01-09', '2026-01-04', '2026-01-01'].map(
      (d) => dueText(d, now)
    ),
    ['today', 'tomorrow', 'in 4 days', '1 day late', '4 days late']
  );
  assert.equal(sinceText('2026-01-05', now), 'since 5 Jan 2026');
  assert.equal(sinceText('2026-01-04', now), 'since 4 Jan 2026 (1 day)');
  assert.equal(sinceText('2026-01-01', now), 'since 1 Jan 2026 (4 days)');
});

test('a stored record is checked', () => {
  const p = { ...after(['submitted', 'J']), due: '2026-02-01', updatedAt: 3 };
  assert.deepEqual(parsePaper(structuredClone(p)), p);
  for (const bad of [null, [], { id: 'x' }, { id: 'x', title: 't' }])
    assert.equal(parsePaper(bad), null);
  assert.deepEqual(
    parsePaper({
      id: 'x',
      title: 't',
      due: 'soon',
      next: ['A', 1],
      submissions: [
        1,
        { venue: 'J', steps: 'no' },
        {
          venue: 'K',
          steps: [
            { state: 'constructor', on: '2026-01-01' },
            { state: 'drafting', on: '2026-01-01' },
            { state: 'review', on: '2026-01-01' },
          ],
        },
      ],
    }),
    {
      ...newPaper('x', 't'),
      next: ['A'],
      submissions: [
        {
          venue: 'K',
          steps: [{ state: 'review', on: '2026-01-01', version: '' }],
        },
      ],
    }
  );
});

test('papers are kept, with or without a document here', async () => {
  const db = new MemoryCareer();
  await db.put('paper:bad', 1);
  await db.put('profile', { id: 'x', title: 't', submissions: [] });
  let clock = 0;
  const papers = new Papers(db, () => ++clock);
  await papers.save(after(['submitted', 'J']));
  await papers.save(newPaper('elsewhere', 'Written in Word'));
  const again = new Papers(db, () => 0);
  await again.load();
  const docs = [
    { id: 'n', name: 'New' },
    { id: 'd', name: 'Light, renamed' },
  ];
  assert.deepEqual(
    again.list(docs).map((p) => [p.title, p.updatedAt]),
    [
      ['New', 0],
      ['Light, renamed', 1],
      ['Written in Word', 2],
    ]
  );
  await again.remove('elsewhere');
  assert.deepEqual(
    (await again.all()).map((p) => p.id),
    ['d']
  );
  assert.equal((await db.all()).length, 3);
});
