import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { createResponder } from './language-protocol.ts';

const LIB = {
  refs: '@book{odum_energy_1996, author = {Odum, H. T.}, title = {T}, year = 1996}',
};

describe('language worker protocol', () => {
  test('an analyze request gets that version’s diagnostics', () => {
    const r = createResponder()({
      type: 'analyze',
      version: 7,
      source: 'a...',
    });
    assert.ok(r?.type === 'diagnostics');
    assert.equal(r.version, 7);
    assert.deepEqual(
      r.diagnostics.map((d) => d.code),
      ['lint/ellipsis']
    );
  });

  test('a citation lookup uses the library the worker was last sent', () => {
    const respond = createResponder();
    const ask = {
      type: 'cite',
      id: 3,
      source: '\\cite{od}',
      offset: 8,
      mode: 'complete',
    };
    const before = respond(ask);
    assert.ok(before?.type === 'cite');
    assert.equal(before.id, 3);
    assert.deepEqual(before.lookup?.entries, []);
    assert.equal(respond({ type: 'library', sources: LIB }), null);
    const after = respond(ask);
    assert.ok(after?.type === 'cite');
    assert.deepEqual(
      after.lookup?.entries.map((e) => e.key),
      ['odum_energy_1996']
    );
  });

  test('anything else is ignored', () => {
    const respond = createResponder();
    for (const m of [
      null,
      'analyze',
      { type: 'other', version: 1, source: '' },
      { type: 'analyze', version: '1', source: '' },
      { type: 'analyze', version: 1, source: 3 },
      { type: 'cite', id: 1, source: '', offset: 0, mode: 'other' },
      { type: 'cite', id: '1', source: '', offset: 0, mode: 'hover' },
      { type: 'library', sources: null },
      { type: 'library', sources: { a: 3 } },
    ])
      assert.equal(respond(m), null);
  });
});
