import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { citeLookup } from './cite-lookup.ts';
import { indexLibrary } from './cite-index.ts';

const entries = indexLibrary({
  refs: '@book{odum_energy_1996, author = {Odum, H. T.}, title = {Environmental Accounting}, year = 1996}\n@misc{other_2000, author = {Other, A.}, title = {Odum revisited}, year = 2000}',
});

/** `|` marks the cursor. */
const at = (marked: string) => ({
  text: marked.replace('|', ''),
  offset: marked.indexOf('|'),
});

describe('citeLookup', () => {
  test('completing: the key being typed and the entries that match it', () => {
    const { text, offset } = at('See \\citep{odu|}');
    const r = citeLookup(entries, text, offset, 'complete');
    assert.equal(r?.context.prefix, 'odu');
    assert.deepEqual(
      r?.entries.map((e) => e.key),
      ['odum_energy_1996', 'other_2000']
    );
  });

  test('hovering: just the entry with the key under the cursor', () => {
    const { text, offset } = at('See \\citep{ODUM_en|ergy_1996}');
    const r = citeLookup(entries, text, offset, 'hover');
    assert.deepEqual(
      r?.entries.map((e) => e.key),
      ['odum_energy_1996']
    );
    const none = at('\\citep{unknown|_key}');
    assert.deepEqual(
      citeLookup(entries, none.text, none.offset, 'hover')?.entries,
      []
    );
  });

  test('outside a citation there is nothing to look up', () => {
    const { text, offset } = at('Plain te|xt');
    assert.equal(citeLookup(entries, text, offset, 'complete'), null);
  });
});
