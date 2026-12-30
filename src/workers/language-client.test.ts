import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { LanguageClient } from './language-client.ts';
import type { WorkerLike } from './language-client.ts';
import { NO_STYLE } from '../latex/lint/style.ts';
import { createResponder } from './language-protocol.ts';
import type { Diagnostic } from '../latex/diagnostics.ts';

/** A worker that answers only when told to, in any order. */
function fakeWorker() {
  const { respond } = createResponder();
  const sent: unknown[] = [];
  let listener: ((e: { data: unknown }) => void) | null = null;
  let terminated = false;
  const worker: WorkerLike = {
    postMessage: (m) => void sent.push(m),
    addEventListener: (_type, fn) => void (listener = fn),
    terminate: () => void (terminated = true),
  };
  return {
    worker,
    sent,
    answer: (i: number) => listener!({ data: respond(sent[i]) }),
    deliver: (data: unknown) => listener!({ data }),
    terminated: () => terminated,
  };
}

describe('LanguageClient', () => {
  test('sends versioned requests and reports results with their source', () => {
    const w = fakeWorker();
    const results: [string, Diagnostic[]][] = [];
    const client = new LanguageClient(w.worker, (s, d) => results.push([s, d]));
    client.analyze('a...');
    assert.deepEqual(w.sent, [{ type: 'analyze', version: 1, source: 'a...' }]);
    w.answer(0);
    assert.equal(results.length, 1);
    assert.equal(results[0][0], 'a...');
    assert.equal(results[0][1][0].code, 'lint/ellipsis');
  });

  test('a result for older text is dropped', () => {
    const w = fakeWorker();
    const results: string[] = [];
    const client = new LanguageClient(w.worker, (s) => results.push(s));
    client.analyze('one');
    client.analyze('two');
    w.answer(1);
    w.answer(0); // late: for text no longer in the editor
    assert.deepEqual(results, ['two']);
  });

  test('the same text isn’t sent twice in a row', () => {
    const w = fakeWorker();
    const client = new LanguageClient(w.worker, () => {});
    client.analyze('x');
    client.analyze('x');
    assert.equal(w.sent.length, 1);
  });

  test('stray messages are ignored, and dispose stops the worker', () => {
    const w = fakeWorker();
    const results: string[] = [];
    const client = new LanguageClient(w.worker, (s) => results.push(s));
    client.analyze('x');
    w.deliver(null);
    w.deliver({ type: 'other', version: 1 });
    w.deliver({ type: 'diagnostics', version: 1, diagnostics: 'no' });
    assert.deepEqual(results, []);
    client.dispose();
    assert.ok(w.terminated());
    client.analyze('y');
    assert.equal(w.sent.length, 1);
  });

  test('the worker’s index of the library is kept for lookups on this thread', () => {
    const w = fakeWorker();
    const client = new LanguageClient(w.worker, () => {});
    assert.equal(client.entries(), null);
    client.setLibrary({
      refs: '@book{odum_energy_1996, author = {Odum, H. T.}, title = {T}, year = 1996}',
    });
    w.answer(0);
    assert.deepEqual(
      client.entries()?.map((e) => e.key),
      ['odum_energy_1996']
    );
  });

  test('an index for a library that has since changed is not kept', () => {
    const w = fakeWorker();
    const client = new LanguageClient(w.worker, () => {});
    client.setLibrary({ a: '@misc{old, title={T}}' });
    client.setLibrary({ a: '@misc{new, title={T}}' });
    w.answer(0);
    assert.equal(client.entries(), null);
    w.answer(1);
    assert.deepEqual(
      client.entries()?.map((e) => e.key),
      ['new']
    );
  });

  test('the same library isn’t sent twice', () => {
    const w = fakeWorker();
    const client = new LanguageClient(w.worker, () => {});
    const sources = { a: '' };
    client.setLibrary(sources);
    client.setLibrary(sources);
    assert.equal(w.sent.length, 1);
  });

  test('repairs and tries are answered by id, whatever else is in between', async () => {
    const w = fakeWorker();
    const client = new LanguageClient(w.worker, () => {});
    const repaired = client.repair('a...');
    const tried = client.tryEdits('ab', [{ start: 1, end: 2, text: '...' }]);
    client.analyze('new text');
    w.answer(2);
    w.answer(1);
    w.answer(0);
    assert.deepEqual(await repaired, {
      edits: [{ start: 1, end: 4, text: '\\ldots' }],
      fixed: 1,
      refused: 0,
    });
    assert.deepEqual(
      (await tried)?.map((d) => d.code),
      ['lint/ellipsis']
    );
  });

  test('a text’s counts are answered by id (#230)', async () => {
    const w = fakeWorker();
    const client = new LanguageClient(w.worker, () => {});
    const whole = client.count('one two');
    const selection = client.count('one');
    w.answer(1);
    w.answer(0);
    assert.equal((await whole)?.words, 2);
    assert.equal((await selection)?.words, 1);
    const never = client.count('three');
    client.dispose();
    assert.equal(await never, null);
  });

  test('a new house style gives the latest text new findings', () => {
    const w = fakeWorker();
    const codes: string[][] = [];
    const client = new LanguageClient(w.worker, (_s, d) =>
      codes.push(d.map((x) => x.code))
    );
    client.setStyle(null); // before there is any text: no answer
    assert.equal(createResponder().respond(w.sent[0]), null);
    client.analyze('a very...');
    w.answer(1);
    client.setStyle({
      ...NO_STYLE,
      rules: { 'lint/ellipsis': 'off' },
      banned: [{ phrase: 'very', instead: '' }],
    });
    w.answer(2);
    client.setStyle(null);
    w.answer(3);
    assert.deepEqual(codes, [
      ['lint/ellipsis'],
      ['lint/banned-phrase'],
      ['lint/ellipsis'],
    ]);
  });

  test('without a worker, a question is answered with null', async () => {
    const w = fakeWorker();
    const client = new LanguageClient(w.worker, () => {});
    const waiting = client.repair('a...');
    client.dispose();
    assert.equal(await waiting, null);
    assert.equal(await client.tryEdits('a', []), null);
  });

  test('after dispose nothing more is sent', () => {
    const w = fakeWorker();
    const client = new LanguageClient(w.worker, () => {});
    client.dispose();
    client.setLibrary({});
    client.analyze('x');
    assert.equal(w.sent.length, 0);
  });
});
