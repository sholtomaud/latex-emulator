import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  decodeReply,
  decodeShare,
  encodeReply,
  encodeShare,
  readFragment,
} from './share-link.ts';
import type { ReviewReply, SharedDocument } from './share-link.ts';

const doc: SharedDocument = {
  id: 'doc-1',
  name: 'On Energy',
  source:
    '\\documentclass{article}\\begin{document}Ünïcode “text” %\\end{document}',
  bib: { refs: '@misc{a, title={T}}' },
};

describe('share links (ADR 0031)', () => {
  test('a document round-trips through its link fragment', async () => {
    const fragment = await encodeShare(doc);
    assert.match(fragment, /^doc=1\.[A-Za-z0-9_-]+$/);
    assert.deepEqual(await decodeShare(fragment), doc);
  });

  test('compressed: a long document makes a much shorter link', async () => {
    const long = { ...doc, source: 'The same sentence again. '.repeat(2000) };
    const fragment = await encodeShare(long);
    assert.ok(fragment.length < long.source.length / 10, `${fragment.length}`);
  });

  test('a reviewer’s comments round-trip', async () => {
    const reply: ReviewReply = {
      id: 'doc-1',
      name: 'On Energy',
      reviewer: 'Alex',
      comments: [{ quote: 'Energy flows', occurrence: 1, text: 'Cite this?' }],
    };
    const fragment = await encodeReply(reply);
    assert.match(fragment, /^comments=1\./);
    assert.deepEqual(await decodeReply(fragment), reply);
  });

  test('anything else is refused, never thrown', async () => {
    for (const bad of [
      '',
      'doc=',
      'doc=2.abc',
      'doc=1.%%%',
      'doc=1.AAAA',
      'comments=1.abc',
    ])
      assert.equal(await decodeShare(bad), null, bad);
    // A reply is not a document, and the other way round.
    assert.equal(
      await decodeShare(
        await encodeReply({ id: 'x', name: 'n', reviewer: 'r', comments: [] })
      ),
      null
    );
    assert.equal(await decodeReply(await encodeShare(doc)), null);
  });

  test('wrong shapes are refused', async () => {
    const { encodePayload } = await import('./share-link.ts');
    for (const value of [
      { id: 1, name: 'n', source: 's', bib: {} },
      { id: 'x', name: 'n', source: 's', bib: { a: 1 } },
      ['not', 'an', 'object'],
    ])
      assert.equal(
        await decodeShare(`doc=${await encodePayload(value)}`),
        null
      );
    const reply = (comments: unknown) =>
      encodePayload({ id: 'x', name: 'n', reviewer: 'r', comments });
    for (const comments of [
      [{ quote: 'q', occurrence: -1, text: 't' }],
      [{ quote: 'q', occurrence: 0 }],
      'none',
    ])
      assert.equal(
        await decodeReply(`comments=${await reply(comments)}`),
        null
      );
  });

  test('a payload that inflates beyond the limit is refused', async () => {
    const { encodePayload } = await import('./share-link.ts');
    const huge = `doc=${await encodePayload({ ...doc, source: 'x'.repeat(9_000_000) })}`;
    assert.equal(await decodeShare(huge), null);
  });

  test('readFragment takes the hash of a location', () => {
    assert.equal(readFragment('#doc=1.abc'), 'doc=1.abc');
    assert.equal(readFragment(''), '');
  });
});
