import { test } from 'node:test';
import assert from 'node:assert/strict';
import { h } from '../render/hnode.ts';
import { renderDiff } from './render-diff.ts';

const page = (...texts: string[]) =>
  h(
    'article',
    {},
    texts.map((t) => (t ? h('p', {}, [h('b', {}, [t])]) : h('hr')))
  );

test('blocks added, removed and changed, each where it is', () => {
  assert.deepEqual(renderDiff(page('a', 'b'), page('a', 'b')), []);
  assert.deepEqual(renderDiff(page('a', 'c'), page('a', 'b', 'c')), [
    { change: 'added', after: 'b' },
  ]);
  assert.deepEqual(renderDiff(page('a', '', 'c'), page('a', 'c')), [
    { change: 'removed', before: '<hr>' },
  ]);
  assert.deepEqual(
    renderDiff(
      page('a', 'b', 'c', 'd', 'e'),
      page('a', 'B', 'c', 'D', 'x', 'e')
    ),
    [
      { change: 'changed', before: 'b', after: 'B' },
      { change: 'changed', before: 'd', after: 'D' },
      { change: 'added', after: 'x' },
    ]
  );
});

test('a document replaced whole is compared in order, not searched', () => {
  const many = (x: string) =>
    page(...Array.from({ length: 450 }, (_, i) => x + i));
  const d = renderDiff(many('a'), many('b'));
  assert.equal(d.length, 450);
  assert.deepEqual(d[1], { change: 'changed', before: 'a1', after: 'b1' });
});
