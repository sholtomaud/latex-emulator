import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { createResponder } from './language-protocol.ts';
import { HunspellDictionary } from '../latex/spell/hunspell.ts';

const LIB = {
  refs: '@book{odum_energy_1996, author = {Odum, H. T.}, title = {T}, year = 1996}',
};

describe('language worker protocol', () => {
  test('an analyze request gets that version’s diagnostics', () => {
    const r = createResponder().respond({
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

  test('the library is indexed in the worker and its entries sent back', () => {
    const { respond } = createResponder();
    const r = respond({ type: 'library', version: 2, sources: LIB });
    assert.ok(r?.type === 'library');
    assert.equal(r.version, 2);
    assert.deepEqual(
      r.entries.map((e) => e.key),
      ['odum_energy_1996']
    );
  });

  test('anything else is ignored', () => {
    const { respond } = createResponder();
    for (const m of [
      null,
      'analyze',
      { type: 'other', version: 1, source: '' },
      { type: 'analyze', version: '1', source: '' },
      { type: 'analyze', version: 1, source: 3 },
      { type: 'cite', id: 1, source: '', offset: 0, mode: 'hover' },
      { type: 'library', version: 1, sources: null },
      { type: 'library', version: 1, sources: { a: 3 } },
      { type: 'library', sources: {} },
      { type: 'count', id: 1, source: 3 },
      { type: 'count', source: '' },
    ])
      assert.equal(respond(m), null);
  });

  test('once the dictionary arrives, the latest text is checked again with spelling', () => {
    const worker = createResponder();
    assert.equal(
      worker.setDictionary(new HunspellDictionary('', '1\nok')),
      null
    );
    worker.respond({ type: 'analyze', version: 4, source: 'ok zzz' });
    const again = worker.setDictionary(new HunspellDictionary('', '1\nok'));
    assert.ok(again?.type === 'diagnostics');
    assert.equal(again.version, 4);
    assert.deepEqual(
      again.diagnostics.map((d) => d.code),
      ['spell/unknown-word']
    );
  });
});
