import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { ThreadWork } from './thread-work.ts';
import type { ThreadAnswer, ThreadJob } from './thread-work.ts';
import {
  CommentsController,
  MemoryThreads,
} from '../../comments/comments-controller.ts';

const SOURCE = 'Energy flows. Emergy remembers.';
const settle = () => new Promise((r) => setTimeout(r, 0));

async function setUp() {
  let n = 0;
  const comments = new CommentsController({
    store: new MemoryThreads(),
    newId: () => `t${++n}`,
    now: () => 1000,
  });
  await comments.openDocument('d1', SOURCE);
  const on = async (author: 'you' | 'assistant') =>
    (await comments.add(
      { start: 0, end: 6, quote: 'Energy' },
      'Say more.',
      author
    ))!.id;
  const problem: { now: string | null } = { now: null };
  const jobs: (ThreadJob & {
    signal: AbortSignal;
    done: (a: Partial<ThreadAnswer>) => void;
  })[] = [];
  const work = new ThreadWork({
    comments,
    problem: () => problem.now,
    answer: (job, signal) =>
      new Promise((resolve) =>
        jobs.push({
          ...job,
          signal,
          done: (a) => resolve({ text: '', edits: 0, error: '', ...a }),
        })
      ),
  });
  const thread = (id: string) =>
    comments.store.getState().threads.find((t) => t.id === id)!;
  const said = (id: string) =>
    thread(id).messages.map((m) => `${m.author}: ${m.text}`);
  return { comments, work, jobs, problem, on, thread, said };
}

describe('Approve, Reply and Reject on a comment (ADR 0083)', () => {
  test('approving asks the assistant, whose answer and changes are kept', async () => {
    const { work, jobs, on, thread, said } = await setUp();
    const id = await on('assistant');
    assert.equal(work.approve(id, ' keep it short '), true);
    await settle();
    assert.equal(work.status(id), 'working');
    assert.equal(jobs[0].ask, 'approve');
    assert.equal(
      jobs[0].thread.messages.at(-1)!.text,
      'Approved: keep it short'
    );
    jobs[0].done({ text: 'Added a sentence.', edits: 1 });
    await settle();
    assert.equal(work.status(id), null);
    assert.deepEqual(said(id), [
      'assistant: Say more.',
      'you: Approved: keep it short',
      'assistant: Added a sentence.',
    ]);
    assert.equal(thread(id).messages.at(-1)!.edits, 1);
    assert.equal(thread(id).messages.at(-1)!.role, 'review');
    assert.equal(thread(id).status, 'open');
  });

  test('several approved: one at a time, in order', async () => {
    const { work, jobs, on } = await setUp();
    const [a, b] = [await on('assistant'), await on('assistant')];
    work.approve(a, '');
    work.approve(b, '');
    await settle();
    assert.equal(jobs.length, 1);
    assert.equal(work.status(b), 'waiting');
    jobs[0].done({ text: 'One.', edits: 1 });
    await settle();
    assert.equal(jobs[1].thread.id, b);
    assert.equal(work.status(b), 'working');
  });

  test('a reply is answered where the assistant takes part, and only there', async () => {
    const { work, jobs, on, said } = await setUp();
    const [note, theirs] = [await on('you'), await on('assistant')];
    work.reply(note, 'Later.');
    work.reply(theirs, '  ');
    work.reply(theirs, 'Why?');
    await settle();
    assert.deepEqual(said(note), ['you: Say more.', 'you: Later.']);
    assert.deepEqual(
      jobs.map((j) => [j.thread.id, j.ask]),
      [[theirs, 'reply']]
    );
    // Another reply while it works is answered next.
    work.reply(theirs, 'And how?');
    jobs[0].done({ text: 'Because.' });
    await settle();
    assert.equal(jobs.length, 2);
    assert.equal(jobs[1].thread.messages.at(-1)!.text, 'Because.');
  });

  test('rejecting closes the comment, with the reason, and asks nobody', async () => {
    const { work, jobs, on, thread, said } = await setUp();
    const [a, b] = [await on('assistant'), await on('assistant')];
    await work.reject(a, 'Out of scope.');
    await work.reject(b, '');
    assert.equal(thread(a).status, 'resolved');
    assert.equal(said(a).at(-1), 'you: Rejected: Out of scope.');
    assert.equal(said(b).at(-1), 'you: Rejected.');
    assert.equal(jobs.length, 0);
  });

  test('when the assistant can’t be asked: approving does nothing, a reply is kept, and both say why', async () => {
    const { work, jobs, problem, on, said } = await setUp();
    const id = await on('assistant');
    problem.now = 'Add a key.';
    assert.equal(work.approve(id, 'yes'), false);
    assert.equal(work.problem(id), 'Add a key.');
    assert.equal(said(id).length, 1);
    work.reply(id, 'Why?');
    await settle();
    assert.equal(said(id).at(-1), 'you: Why?');
    assert.equal(work.problem(id), 'Add a key.');
    assert.equal(jobs.length, 0);
    // Try again asks what was asked last.
    work.retry(id);
    assert.equal(work.problem(id), 'Add a key.');
    problem.now = null;
    work.retry(id);
    await settle();
    assert.equal(jobs[0].ask, 'reply');
    assert.equal(work.problem(id), '');
    work.retry('elsewhere');
    assert.equal(jobs.length, 1);
  });

  test('a failure says why and can be tried again, without saying Approved twice', async () => {
    const { work, jobs, on, said } = await setUp();
    const id = await on('assistant');
    work.approve(id, '');
    await settle();
    jobs[0].done({ error: 'model not loaded' });
    await settle();
    assert.equal(work.problem(id), 'model not loaded');
    assert.deepEqual(said(id), ['assistant: Say more.', 'you: Approved.']);
    work.approve(id, '');
    await settle();
    assert.equal(said(id).length, 2);
    // Changes made before a failure are told in the comment.
    jobs[1].done({ error: 'connection lost', edits: 2 });
    await settle();
    assert.equal(
      said(id).at(-1),
      'assistant: I changed the text but didn’t finish: connection lost'
    );
  });

  test('stopping ends the work, or takes it out of the queue', async () => {
    const { work, jobs, on, said } = await setUp();
    const [a, b] = [await on('assistant'), await on('assistant')];
    work.approve(a, '');
    work.approve(b, '');
    await settle();
    work.stop(b);
    assert.equal(work.status(b), null);
    work.stop(a);
    assert.equal(jobs[0].signal.aborted, true);
    assert.equal(work.status(a), null);
    jobs[0].done({ text: 'Too late.' });
    await settle();
    assert.equal(jobs.length, 1);
    assert.equal(said(a).at(-1), 'you: Approved.');
  });

  test('rejecting one being worked on stops it', async () => {
    const { work, jobs, on } = await setUp();
    const id = await on('assistant');
    work.approve(id, '');
    await settle();
    await work.reject(id, '');
    assert.equal(jobs[0].signal.aborted, true);
  });

  test('opening another document stops everything', async () => {
    const { work, jobs, on, comments } = await setUp();
    const [a, b] = [await on('assistant'), await on('assistant')];
    work.approve(a, '');
    work.approve(b, '');
    await settle();
    await comments.openDocument('d2', 'Else.');
    assert.equal(jobs[0].signal.aborted, true);
    jobs[0].done({ text: 'Late.', edits: 1 });
    await settle();
    assert.equal(jobs.length, 1);
    assert.deepEqual(work.store.getState(), { status: {}, problems: {} });
    await comments.openDocument('d1', SOURCE);
    assert.equal(comments.store.getState().threads[0].messages.length, 2);
  });
});
