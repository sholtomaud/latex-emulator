import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { respond } from './language-protocol.ts';

describe('language worker protocol', () => {
  test('an analyze request gets that version’s diagnostics', () => {
    const r = respond({ type: 'analyze', version: 7, source: 'a...' });
    assert.equal(r?.type, 'diagnostics');
    assert.equal(r?.version, 7);
    assert.deepEqual(
      r?.diagnostics.map((d) => d.code),
      ['lint/ellipsis']
    );
  });

  test('anything else is ignored', () => {
    for (const m of [
      null,
      'analyze',
      { type: 'other', version: 1, source: '' },
      { type: 'analyze', version: '1', source: '' },
      { type: 'analyze', version: 1, source: 3 },
    ])
      assert.equal(respond(m), null);
  });
});
