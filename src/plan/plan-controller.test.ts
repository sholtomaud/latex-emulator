import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import type { Range } from '../latex/source.ts';
import { PlanController, planRequest } from './plan-controller.ts';
import { planRows } from './plan.ts';
import { ThreadWork } from '../assistant/threads/thread-work.ts';
import { replaceText } from '../changes/changes.ts';
import { fakeHost } from '../commands/fake-host.ts';
import { isSuggestedSection } from '../comments/threads.ts';

const SRC = String.raw`\documentclass{article}
\begin{document}
\section{Introduction}
Two words.
\section{Discussion}
Last words.
\end{document}
`;

async function setUp() {
  const host = await fakeHost(SRC);
  const { comments } = host;
  const asked: string[] = [];
  const editable = { now: true };
  const pending: Range[] = [];
  const work = new ThreadWork({
    comments,
    problem: () => null,
    answer: async ({ thread }) => {
      asked.push(thread.messages.at(-1)!.text);
      return { text: 'Written.', edits: 1, error: '' };
    },
  });
  const plan = new PlanController({
    comments,
    work,
    insert(at, text) {
      if (!editable.now) return false;
      host.source = host.source.slice(0, at) + text + host.source.slice(at);
      comments.applyEdits(
        [{ offset: at, removed: 0, inserted: text.length }],
        host.source
      );
      return true;
    },
    edit(edits) {
      if (!editable.now) return false;
      // From the last, as the editor reports them.
      host.source = replaceText(host.source, edits);
      comments.applyEdits(
        edits.map((e) => ({
          offset: e.start,
          removed: e.end - e.start,
          inserted: e.text.length,
        })),
        host.source
      );
      return true;
    },
    pending: () => pending,
  });
  const suggest = (
    title: string,
    level: number,
    quote = '\\section{Introduction}',
    after?: string
  ) => {
    const start = host.source.indexOf(quote);
    return comments
      .add(
        { start, end: start + quote.length, quote },
        `New section: ${title}`,
        'assistant',
        { title, about: `About ${title}`, level, after }
      )
      .then((t) => t!.id);
  };
  const thread = (id: string) =>
    comments.store.getState().threads.find((t) => t.id === id)!;
  const titles = () =>
    planRows(host.source, comments.store.getState().threads).map(
      (r) => `${r.thread ? '+' : ''}${r.title}`
    );
  return {
    host,
    comments,
    work,
    plan,
    suggest,
    thread,
    titles,
    asked,
    editable,
    pending,
  };
}

const settle = () => new Promise((r) => setTimeout(r, 0));

describe('settling the plan (ADR 0084)', () => {
  test('approving a section puts its heading in the text, without asking the model', async () => {
    const { host, plan, suggest, thread, titles, asked } = await setUp();
    const id = await suggest('Methods', 1);
    assert.deepEqual(titles(), ['Introduction', '+Methods', 'Discussion']);
    assert.equal(await plan.approve(id, 'short, please'), true);
    assert.match(host.source, /Two words\.\n\n\\section\{Methods\}\n\\section/);
    assert.deepEqual(titles(), ['Introduction', 'Methods', 'Discussion']);
    const t = thread(id);
    // Its comment is on its own heading now, to be written from there.
    assert.equal(t.anchor.quote, '\\section{Methods}');
    assert.equal(t.status, 'open');
    assert.equal(isSuggestedSection(t), false);
    assert.equal(t.messages.at(-1)!.text, 'Approved: short, please');
    assert.deepEqual(asked, []);
  });

  test('approved in any order, sections keep the order suggested', async () => {
    const { plan, suggest, titles } = await setUp();
    const a = await suggest('A', 1);
    const b = await suggest('B', 1);
    const c = await suggest('C', 1, undefined, b);
    const want = (s: string) => s.replace(/\+/g, '');
    const order = ['Introduction', 'A', 'B', 'C', 'Discussion'];
    for (const id of [a, c, b]) {
      await plan.approve(id, '');
      assert.deepEqual(titles().map(want), order);
    }
    assert.deepEqual(titles(), order);
  });

  test('one in another suggested section brings that one with it', async () => {
    const { plan, suggest, titles, thread } = await setUp();
    const cases = await suggest('Cases', 1);
    const setup = await suggest('Setup', 2, undefined, cases);
    const results = await suggest('Results', 2, undefined, setup);
    await plan.approve(results, '');
    assert.deepEqual(titles(), [
      'Introduction',
      'Cases',
      '+Setup',
      'Results',
      'Discussion',
    ]);
    assert.equal(thread(setup).anchor.quote, '\\section{Cases}');
  });

  test('rejecting one closes it and what is in it; what follows it stays', async () => {
    const { plan, suggest, titles, thread } = await setUp();
    const cases = await suggest('Cases', 1);
    const setup = await suggest('Setup', 2, undefined, cases);
    const deeper = await suggest('Deeper', 3, undefined, setup);
    const limits = await suggest('Limits', 1, undefined, cases);
    await plan.reject(cases, 'No data.');
    assert.deepEqual(titles(), ['Introduction', '+Limits', 'Discussion']);
    assert.equal(thread(cases).messages.at(-1)!.text, 'Rejected: No data.');
    for (const id of [cases, setup, deeper])
      assert.equal(thread(id).status, 'resolved');
    assert.equal(thread(limits).section!.after, undefined);
  });

  test('all at once: sections and what is suggested for headings', async () => {
    const { comments, plan, suggest, titles, asked } = await setUp();
    await suggest('A', 1);
    await suggest('B', 1);
    const quote = '\\section{Discussion}';
    const start = SRC.indexOf(quote);
    await comments.add(
      { start, end: start + quote.length, quote },
      'Expand.',
      'assistant'
    );
    assert.equal(plan.waiting().length, 3);
    await plan.approveAll();
    await settle();
    assert.deepEqual(titles(), ['Introduction', 'A', 'B', 'Discussion']);
    assert.deepEqual(asked, ['Approved.']);
    // Sections approved and not yet written aren't asked about again.
    assert.deepEqual(plan.waiting(), []);
  });

  test('reject all', async () => {
    const { plan, suggest, titles } = await setUp();
    const a = await suggest('A', 1);
    await suggest('B', 2, undefined, a);
    await plan.rejectAll();
    assert.deepEqual(titles(), ['Introduction', 'Discussion']);
    assert.deepEqual(plan.waiting(), []);
  });

  test('a text that can’t be edited now: nothing is approved, and it says why', async () => {
    const { plan, work, suggest, thread, editable } = await setUp();
    const id = await suggest('A', 1);
    editable.now = false;
    assert.equal(await plan.approve(id, 'yes'), false);
    assert.match(work.problem(id), /can’t be edited now/);
    assert.equal(work.canRetry(id), false);
    assert.equal(thread(id).messages.length, 1);
    assert.equal(await plan.approve('nothing', ''), false);
  });

  test('write it: the assistant writes an approved section', async () => {
    const { plan, suggest, thread, asked } = await setUp();
    const id = await suggest('A', 1);
    await plan.approve(id, '');
    assert.equal(plan.write(id, 'two paragraphs'), true);
    await settle();
    assert.deepEqual(asked, ['Write it: two paragraphs']);
    assert.equal(thread(id).messages.at(-1)!.text, 'Written.');
  });
});

describe('the author’s note on a section (ADR 0087)', () => {
  test('kept in the LaTeX, changed and removed, and no model is asked', async () => {
    const { host, plan, asked } = await setUp();
    const id = 'section:introduction';
    assert.equal(plan.setNote(id, 'Why.'), null);
    assert.match(host.source, /\\section\{Introduction\}\n% plan: Why\.\nTwo/);
    assert.equal(plan.setNote(id, ''), null);
    assert.equal(host.source, SRC);
    await settle();
    assert.deepEqual(asked, []);
  });

  test('says why it can’t be kept', async () => {
    const { host, plan, editable } = await setUp();
    assert.match(plan.setNote('section:gone', 'x')!, /isn’t in the document/);
    editable.now = false;
    assert.match(
      plan.setNote('section:discussion', 'x')!,
      /can’t be edited now/
    );
    assert.equal(plan.setNote('section:discussion', ''), null);
    assert.equal(host.source, SRC);
  });
});

describe('editing the plan as Markdown (ADR 0088)', () => {
  const swapped = '# Discussion\nFor whom?\n\n# Introduction';

  test('saved to the LaTeX, and comments go with the text that moves', async () => {
    const { host, comments, plan, thread, asked } = await setUp();
    const on = (quote: string) => {
      const start = SRC.indexOf(quote);
      return comments.add(
        { start, end: start + quote.length, quote },
        'Hm.',
        'you'
      );
    };
    const threads = [
      await on('\\section{Introduction}'),
      await on('Two words'),
      await on('Last words'),
    ];
    const base = plan.markdown();
    assert.equal(base, '# Introduction\n\n# Discussion\n');
    assert.equal(await plan.save(base, swapped), null);
    assert.equal(plan.markdown(), `${swapped}\n`);
    for (const t of threads) {
      const { anchor } = thread(t!.id);
      assert.equal(anchor.quote, t!.anchor.quote);
      assert.equal(
        host.source.slice(anchor.start, anchor.end),
        t!.anchor.quote
      );
    }
    assert.equal(await plan.save(plan.markdown(), `${swapped}\n`), null);
    assert.deepEqual(asked, []);
  });

  test('saying first what it does', async () => {
    const { host, plan } = await setUp();
    const made = plan.check(swapped);
    assert.ok('steps' in made);
    assert.deepEqual(made.steps, [
      'Move “Discussion” to the start',
      'Change the note on “Discussion”',
    ]);
    assert.equal(host.source, SRC);
  });

  test('not over a plan that changed meanwhile, nor a text that can’t be edited', async () => {
    const { host, plan, editable, pending } = await setUp();
    const base = plan.markdown();
    assert.match((await plan.save('# Old\n', swapped))!, /have changed since/);
    assert.match((await plan.save(base, 'Words.'))!, /Start with a heading/);
    editable.now = false;
    assert.match((await plan.save(base, swapped))!, /can’t be edited now/);
    editable.now = true;
    pending.push({ start: 0, end: SRC.length });
    assert.match((await plan.save(base, swapped))!, /tracked changes/);
    assert.equal(host.source, SRC);
  });
});

test('asking for a plan', () => {
  assert.match(planRequest(' About 5,000 words. '), /About 5,000 words\./);
  assert.match(planRequest(''), /^Suggest a plan/);
});
