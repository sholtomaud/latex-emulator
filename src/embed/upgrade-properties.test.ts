import { test } from 'node:test';
import assert from 'node:assert/strict';
import { upgradeProperties } from './upgrade-properties.ts';

test('a value set before the class loaded goes through its setter', () => {
  const seen: string[] = [];
  class El {
    set source(v: string) {
      seen.push(v);
    }
  }
  const el = new El();
  Object.defineProperty(el, 'source', {
    value: 'early',
    configurable: true,
    writable: true,
    enumerable: true,
  });
  upgradeProperties(el, ['source', 'missing']);
  assert.deepEqual(seen, ['early']);
  assert.equal(Object.prototype.hasOwnProperty.call(el, 'source'), false);
});
