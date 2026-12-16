import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { closestName } from './suggest.ts';

describe('closestName', () => {
  const names = ['textbf', 'textit', 'texttt', 'section', 'emph', 'item'];

  test('one or two edits away', () => {
    assert.equal(closestName('textbff', names), 'textbf');
    assert.equal(closestName('sectoin', names), 'section');
    assert.equal(closestName('secton', names), 'section');
    assert.equal(closestName('emhp', names), 'emph');
  });

  test('short names allow one edit only', () => {
    assert.equal(closestName('ietm', names), 'item');
    assert.equal(closestName('emxx', names), null);
  });

  test('the first letter must match', () => {
    assert.equal(closestName('xtem', names), null);
  });

  test('nothing near, or the name itself', () => {
    assert.equal(closestName('zzqqx', names), null);
    assert.equal(closestName('emph', ['emph']), null);
  });
});
