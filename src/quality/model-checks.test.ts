import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { ModelChecks } from './model-checks.ts';
import type { ModelCheck } from './model-checks.ts';
import type { ModelFinding } from './model-findings.ts';
import { introduced } from './repair.ts';
import { clarity } from './checks/clarity.ts';
import { MemoryReadings } from './readings.ts';
import { MemoryReviewed } from '../assistant/review/review-controller.ts';
import type { ChatMessage } from '../assistant/providers.ts';
import { replaceText } from '../changes/changes.ts';
import { analyze } from '../latex/analyze.ts';
import {
  CommentsController,
  MemoryThreads,
} from '../comments/comments-controller.ts';

const P1 =
  'The model of the system that we ran in 2019 shows that this is stable \\cite{odum}.';
const P2 =
  'A second paragraph says quite enough for a reader to follow the argument.';
const doc = (...p: string[]) =>
  `\\begin{document}\n${p.join('\n\n')}\n\\end{document}\n`;
const answer = (...findings: ModelFinding[]) => JSON.stringify({ findings });

async function make(
  o: {
    source?: string;
    checks?: ModelCheck[];
    problem?: string;
    worker?: boolean;
    skipped?: Set<string>;
    reply?: (history: ChatMessage[], n: number) => string | Promise<string>;
  } = {}
) {
  let n = 0;
  let source = o.source ?? doc(P1, P2);
  let documentId = 'd';
  const comments = new CommentsController({
    store: new MemoryThreads(),
    newId: () => `t${++n}`,
    now: () => 1,
  });
  await comments.openDocument('d', source);
  const readings = new MemoryReadings();
  const asked: ChatMessage[][] = [];
  const notes: string[] = [];
  const edit = (start: number, end: number, text: string) => {
    source = replaceText(source, [{ start, end, text }]);
    comments.applyEdits(
      [{ offset: start, removed: end - start, inserted: text.length }],
      source
    );
  };
  const checks = new ModelChecks({
    checks: () => o.checks ?? [clarity],
    document: () => ({ id: documentId, source }),
    diagnostics: (s) => analyze(s).diagnostics,
    comments,
    suggest: (e, note) => {
      edit(e.start, e.end, e.text);
      notes.push(note);
      return true;
    },
    tryEdits: async (s, edits) => {
      if (o.worker === false) return null;
      const after = replaceText(s, edits);
      const found = (x: string) => analyze(x).diagnostics;
      return introduced(found(s), s, found(after), after);
    },
    settled: new MemoryReviewed(),
    readings,
    skipped: () => o.skipped ?? new Set(),
    problem: () => o.problem ?? null,
    ask: async (system, history, signal) => {
      assert.match(system, /^You check[^]*Answer with one JSON object/);
      asked.push([...history]);
      const reply = await (o.reply?.(history, asked.length) ?? answer());
      if (signal.aborted) throw new Error('aborted');
      return reply;
    },
  });
  return {
    checks,
    comments,
    readings,
    asked,
    notes,
    source: () => source,
    change: (from: string, to: string) => {
      const start = source.indexOf(from);
      edit(start, start + from.length, to);
    },
    close: () => {
      documentId = 'other';
      checks.documentChanged('other');
    },
    status: () => checks.store.getState().status,
    threads: () =>
      comments.store
        .getState()
        .threads.map((t) => [t.anchor.quote, t.messages[0].text, t.status]),
  };
}

const VAGUE: ModelFinding = {
  quote: 'this is stable',
  problem: '“This” could be the model or the system.',
};

describe('ModelChecks', () => {
  test('an edit that holds up becomes a suggested change, and is not checked again', async () => {
    const t = await make({
      reply: (_h, n) =>
        n === 1
          ? answer({ ...VAGUE, replacement: 'the system is stable' })
          : answer(),
    });
    await t.checks.run();
    assert.equal(t.asked.length, 2);
    assert.match(t.source(), /shows that the system is stable \\cite\{odum\}/);
    assert.deepEqual(t.notes, [
      'Clarity: “This” could be the model or the system.',
    ]);
    assert.equal(
      t.status(),
      'Checked 2 passages: 1 suggested change, 0 comments.'
    );
    await t.checks.run();
    assert.equal(t.asked.length, 2);
    assert.match(t.status(), /2 unchanged since the last check/);
  });

  test('without an edit it is a comment, which a later run resolves once put right', async () => {
    const t = await make({
      reply: (h) =>
        h[0].content.includes('this is stable') ? answer(VAGUE) : answer(),
    });
    await t.checks.run();
    const text = 'Clarity: “This” could be the model or the system.';
    assert.deepEqual(t.threads(), [['this is stable', text, 'open']]);
    // Edited but not put right: the comment stays the only one.
    t.change('2019', '2020');
    await t.checks.run();
    assert.equal(t.asked.length, 3);
    assert.deepEqual(t.threads(), [['this is stable', text, 'open']]);
    t.change('is stable', 'one is stable');
    await t.checks.run();
    t.change('this one', 'the model');
    await t.checks.run();
    assert.equal(t.threads()[0][2], 'resolved');
  });

  test('what fails a check goes back once with the reason, then is dropped', async () => {
    for (const [bad, why] of [
      [{ quote: 'not there', problem: 'x' }, /the quote is not in the text/],
      [{ quote: 'that', problem: 'x' }, /more than once/],
      [
        { quote: P1, problem: 'x', replacement: 'It is stable.' },
        /changes the citations, references and labels/,
      ],
      [
        { quote: 'in 2019', problem: 'x', replacement: 'in 2091' },
        /changes the numbers/,
      ],
      [
        { quote: 'that we ran', problem: 'x', replacement: 'we ran\\emph{' },
        /causes a new problem/,
      ],
    ] as [ModelFinding, RegExp][]) {
      const t = await make({ source: doc(P1), reply: () => answer(bad) });
      const before = t.source();
      await t.checks.run();
      assert.equal(t.asked.length, 2);
      assert.match(t.asked[1].at(-1)!.content, why);
      assert.equal(t.source(), before);
      assert.deepEqual(t.threads(), []);
      assert.match(t.status(), /1 finding failed the checks\./);
    }
  });

  test('a corrected answer counts', async () => {
    const t = await make({
      source: doc(P1),
      reply: (_h, n) =>
        n === 1 ? answer({ ...VAGUE, quote: 'This is stable' }) : answer(VAGUE),
    });
    await t.checks.run();
    assert.equal(t.threads().length, 1);
    assert.equal(
      t.status(),
      'Checked 1 passage: 0 suggested changes, 1 comment.'
    );
  });

  test('without the rules to confirm it, an edit is only offered in a comment', async () => {
    const t = await make({
      source: doc(P1),
      worker: false,
      reply: () => answer({ ...VAGUE, replacement: 'the system is stable' }),
    });
    const before = t.source();
    await t.checks.run();
    assert.equal(t.source(), before);
    assert.match(t.threads()[0][1], /Perhaps: the system is stable$/);
  });

  test('a model that can’t answer in JSON stops the run, saying so', async () => {
    const t = await make({ reply: () => 'Looks good to me!' });
    await t.checks.run();
    assert.equal(t.asked.length, 2);
    assert.match(t.asked[1].at(-1)!.content, /only the JSON/);
    assert.match(
      t.status(),
      /^Stopped after 0 of 2: the model didn’t answer as asked\./
    );
  });

  test('says why it can’t run, and when there is nothing to do', async () => {
    const t = await make({ problem: 'Add a key.' });
    await t.checks.run();
    assert.equal(t.status(), 'Add a key.');
    const empty = await make({ source: 'Hi.' });
    await empty.checks.run();
    assert.equal(empty.status(), 'There is nothing to check yet.');
  });

  test('Stop keeps what was settled; the rest waits for the next run', async () => {
    const t = await make({
      reply: (_h, n) => {
        if (n === 2) t.checks.stop();
        return answer();
      },
    });
    await t.checks.run();
    assert.match(t.status(), /^Stopped after 1 of 2\./);
    await t.checks.run();
    assert.equal(t.asked.length, 3);
    assert.match(t.status(), /^Checked 2 passages/);
  });

  test('closing the document ends the run without touching the next one', async () => {
    const t = await make({
      reply: () => {
        t.close();
        return answer(VAGUE);
      },
    });
    await t.checks.run();
    assert.deepEqual(t.checks.store.getState(), {
      running: false,
      status: '',
      readings: [],
    });
    assert.deepEqual(t.threads(), []);
  });

  test('a paragraph rewritten while the model reads gets no comment', async () => {
    const t = await make({
      source: doc(P1),
      reply: () => {
        t.change('that we ran', 'we ran');
        return answer(VAGUE);
      },
    });
    await t.checks.run();
    assert.deepEqual(t.threads(), []);
  });

  test('a quote copied with its line break as a space is found', async () => {
    const t = await make({
      source: doc(P1.replace('this is', 'this\nis')),
      reply: () => answer(VAGUE),
    });
    await t.checks.run();
    assert.equal(t.threads()[0][0], 'this\nis stable');
  });
});

/** Keeps the first word of each paragraph; the second check counts them. */
const words: ModelCheck = {
  ...clarity,
  id: 'words',
  name: 'Words',
  reading: {
    field: 'word',
    shape: '"..."',
    rules: 'the first word.',
    parse: (v) => (typeof v === 'string' ? { word: v } : null),
    edited: (v, quote, replacement) => ({
      ...(v as object),
      quote,
      replacement,
    }),
  },
};
const counted: ModelCheck = {
  ...clarity,
  id: 'counted',
  name: 'Counted',
  tasks: ({ source, readings }) => [
    { start: 0, text: source, message: `${readings?.length} words` },
  ],
};

describe('ModelChecks readings', () => {
  const reply = (h: ChatMessage[]) =>
    h[0].content.endsWith('words')
      ? answer()
      : JSON.stringify({
          word: h[0].content.split(/\s/)[1],
          findings: [],
        });
  const kept = (t: Awaited<ReturnType<typeof make>>) =>
    t.checks.store
      .getState()
      .readings.map((r) => (r.value as { word: string }).word);

  test('what a check reads is kept, shown and given to the next check', async () => {
    const t = await make({ checks: [words, counted], reply });
    await t.checks.run();
    assert.equal(t.asked.at(-1)![0].content, '2 words');
    assert.deepEqual(kept(t), ['The', 'A']);
    // Only what changed is read again; what is gone is forgotten.
    t.change(`${P1}\n\n`, '');
    await t.checks.run();
    assert.equal(t.asked.length, 4);
    assert.deepEqual(kept(t), ['A']);
    // Shown when the document is opened again.
    t.checks.documentChanged('x');
    assert.deepEqual(kept(t), []);
    t.checks.documentChanged('d');
    await new Promise((r) => setTimeout(r));
    assert.deepEqual(kept(t), ['A']);
  });

  test('a passage whose reading was lost is read again', async () => {
    const t = await make({ checks: [words], reply });
    await t.checks.run();
    await t.readings.delete('d');
    await t.checks.run();
    assert.equal(t.asked.length, 4);
  });

  test('an answer without the reading is asked for again', async () => {
    const t = await make({ source: doc(P1), checks: [words] });
    await t.checks.run();
    assert.equal(t.asked.length, 2);
    assert.match(t.status(), /didn’t answer as asked/);
  });

  test('the reading follows the check’s own edit', async () => {
    const t = await make({
      source: doc(P1),
      checks: [words],
      reply: () =>
        JSON.stringify({
          word: 'The',
          findings: [{ ...VAGUE, replacement: 'it is stable' }],
        }),
    });
    await t.checks.run();
    assert.deepEqual(t.checks.store.getState().readings[0].value, {
      word: 'The',
      quote: 'this is stable',
      replacement: 'it is stable',
    });
    await t.checks.run();
    assert.equal(t.asked.length, 1);
  });

  test('a check switched off isn’t asked, and keeps what it knew', async () => {
    const skipped = new Set<string>();
    const t = await make({ checks: [words, clarity], skipped, reply });
    await t.checks.run();
    assert.equal(t.asked.length, 4);
    skipped.add('words');
    t.change('A second', 'The second');
    await t.checks.run();
    assert.equal(t.asked.length, 5);
    assert.match(t.status(), /^Checked 2 passages/);
    assert.deepEqual(kept(t), ['The']);
    skipped.clear();
    await t.checks.run();
    assert.equal(t.asked.length, 6);
    assert.deepEqual(kept(t), ['The', 'The']);
  });

  test('a run stopped by an error keeps the readings it had', async () => {
    const t = await make({
      checks: [words],
      reply: (h, n) => {
        if (n > 2) throw new Error('No credit.');
        return reply(h);
      },
    });
    await t.checks.run();
    t.change('The model', 'Our model');
    await t.checks.run();
    assert.equal(
      t.status(),
      'Stopped after 0 of 2: No credit. 0 suggested changes, 0 comments.'
    );
    assert.deepEqual(kept(t), ['The', 'A']);
  });

  test('asked for some checks and sections, it leaves the rest as they were', async () => {
    const other: ModelCheck = { ...clarity, id: 'other', name: 'Other' };
    const t = await make({
      source: doc('\\section{One}', P1, '\\section{Two}', P2),
      checks: [clarity, other],
      skipped: new Set(['other']),
    });
    // What is asked for runs, whatever is switched off.
    const status = await t.checks.run({
      only: new Set(['other']),
      sections: [2, 9], // 0 is what comes before the first heading
    });
    assert.equal(status, 'Checked 1 passage: 0 suggested changes, 0 comments.');
    assert.equal(t.asked.length, 1);
    assert.match(t.asked[0][0].content, /A second paragraph/);
    await t.checks.run({ only: new Set(['other']) });
    assert.equal(t.asked.length, 2);
    // The other check knows nothing of it.
    await t.checks.run();
    assert.equal(t.asked.length, 4);
    await t.checks.run({ only: new Set(['other', 'clarity']) });
    assert.equal(t.asked.length, 4);
  });

  test('a second run while one is on says so', async () => {
    const t = await make({
      reply: async () => {
        assert.equal(await t.checks.run(), 'Another check is running.');
        return answer();
      },
    });
    await t.checks.run();
  });

  test('each check reads the text the one before it left', async () => {
    const t = await make({
      source: doc(P1),
      checks: [clarity, words],
      reply: (h, n) =>
        n === 1 ? answer({ ...VAGUE, replacement: 'it is stable' }) : reply(h),
    });
    await t.checks.run();
    assert.match(t.asked[1][0].content, /it is stable/);
  });
});

describe('ModelChecks on the whole text', () => {
  const whole: ModelCheck = {
    ...clarity,
    id: 'whole',
    name: 'Whole',
    tasks: () => [
      { start: 0, text: '', message: 'outline', key: 'outline', whole: true },
    ],
  };

  test('a quote may be anywhere in the body, and the first place counts', async () => {
    let found: ModelFinding[] = [
      { quote: 'that', problem: 'Which?', replacement: 'which' },
      { quote: 'document', problem: 'Not in the body.' },
    ];
    const check = { ...whole };
    const t = await make({ checks: [check], reply: () => answer(...found) });
    const before = t.source();
    await t.checks.run();
    // It never edits: the author decides about the whole.
    assert.equal(t.source(), before);
    assert.deepEqual(t.threads(), [
      ['that', 'Whole: Which?\n\nPerhaps: which', 'open'],
    ]);
    const { start } = t.comments.store.getState().threads[0].anchor;
    assert.equal(start, before.indexOf('that'));
    assert.match(t.asked[1].at(-1)!.content, /“document”: the quote is not in/);

    // Raised again, it stays the one comment; no longer raised, it goes.
    check.tasks = () => [{ ...whole.tasks({} as never)[0], key: 'b' }];
    found = found.slice(0, 1);
    await t.checks.run();
    assert.deepEqual(
      t.threads().map(([, , status]) => status),
      ['open']
    );
    check.tasks = () => [{ ...whole.tasks({} as never)[0], key: 'c' }];
    found = [];
    await t.checks.run();
    assert.equal(t.threads()[0][2], 'resolved');
  });

  test('a check with long tasks may give more findings', async () => {
    const t = await make({
      checks: [{ ...whole, maxFindings: 4 }],
      reply: () =>
        answer(
          ...['model', 'system', 'shows', 'second'].map((quote) => ({
            quote,
            problem: 'x',
          }))
        ),
    });
    await t.checks.run();
    assert.equal(t.threads().length, 4);
  });
});
