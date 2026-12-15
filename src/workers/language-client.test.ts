import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { LanguageClient } from './language-client.ts';
import type { WorkerLike } from './language-client.ts';
import { createResponder } from './language-protocol.ts';
import type { Diagnostic } from '../latex/diagnostics.ts';

/** A worker that answers only when told to, in any order. */
function fakeWorker() {
  const respond = createResponder();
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

  test('citation lookups are answered by id, in any order', async () => {
    const w = fakeWorker();
    const client = new LanguageClient(w.worker, () => {});
    client.setLibrary({
      refs: '@book{odum_energy_1996, author = {Odum, H. T.}, title = {T}, year = 1996}',
    });
    w.answer(0); // the library: no reply
    const a = client.cite('\\cite{od}', 8, 'complete');
    const b = client.cite('\\cite{odum_energy_1996}', 9, 'hover');
    w.answer(2);
    w.answer(1);
    assert.deepEqual(
      (await a)?.entries.map((e) => e.key),
      ['odum_energy_1996']
    );
    assert.equal((await b)?.context.prefix, 'odu');
  });

  test('the same library isn’t sent twice', () => {
    const w = fakeWorker();
    const client = new LanguageClient(w.worker, () => {});
    const sources = { a: '' };
    client.setLibrary(sources);
    client.setLibrary(sources);
    assert.equal(w.sent.length, 1);
  });

  test('disposing answers pending lookups with nothing; later ones get nothing', async () => {
    const w = fakeWorker();
    const client = new LanguageClient(w.worker, () => {});
    const pending = client.cite('\\cite{x}', 7, 'complete');
    client.dispose();
    assert.equal(await pending, null);
    assert.equal(await client.cite('\\cite{x}', 7, 'complete'), null);
    client.setLibrary({});
    assert.equal(w.sent.length, 1);
  });
});
