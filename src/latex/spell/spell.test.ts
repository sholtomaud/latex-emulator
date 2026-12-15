import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { parse } from '../parser/parser.ts';
import { spellCheck } from './spell.ts';
import { HunspellDictionary } from './hunspell.ts';

const dict = new HunspellDictionary(
  'SET UTF-8\nTRY etaoinshr\n',
  '4\nthe\ncat\nsat\nmat\n'
);

describe('spellCheck', () => {
  test('unknown words become info diagnostics with suggestions as fixes', () => {
    const src = 'The cat sta on teh mat.';
    const ds = spellCheck(parse(src).root, src, dict);
    assert.deepEqual(
      ds.map((d) => src.slice(d.range.start, d.range.end)),
      ['sta', 'on', 'teh']
    );
    const [sta] = ds;
    assert.equal(sta.code, 'spell/unknown-word');
    assert.equal(sta.source, 'spell');
    assert.equal(sta.severity, 'info');
    assert.match(sta.message, /“sta”/);
    assert.deepEqual(
      sta.fixes?.map((f) => f.edits[0].text),
      ['sat']
    );
    assert.equal(ds[1].fixes, undefined);
  });
});
