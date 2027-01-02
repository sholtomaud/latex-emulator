import assert from 'node:assert';
import { describe, test } from 'node:test';
import { makeRevision, parseRevision, sameContent } from './content.ts';
import type { Content } from './content.ts';
import { History } from './history.ts';
import { mergeRevisions } from './merge.ts';
import { contentOf } from './test-devices.ts';
import { newThread } from '../comments/threads.ts';
import type { Change } from '../changes/changes.ts';

const at = { doc: 'd', at: 1, device: 'Mac' };
const first = (content: Content | null, parents: string[] = [], n = 1) =>
  makeRevision({ ...at, at: n, parents, content });
const SHA = 'b'.repeat(64);

describe('a revision', () => {
  test('survives the journey, and one that was changed does not', async () => {
    const r = await first(
      contentOf('Text', { images: { 'b.png': SHA, 'a.png': SHA } })
    );
    const back = JSON.parse(JSON.stringify(r)) as typeof r;
    assert.deepStrictEqual(await parseRevision(back), r);
    const { content, ...place } = r;
    assert.deepStrictEqual(await parseRevision(place), place);
    assert.ok(await parseRevision(await first(null)));
    for (const bad of [
      null,
      { ...r, id: 'x' },
      { ...r, at: 'x' },
      { ...r, at: 2 },
      { ...r, parents: ['x'] },
      { ...r, content: { ...content, source: 'Other' } },
      { ...r, content: { ...content, kind: 'x' } },
      { ...r, content: { ...content, name: 1 } },
      { ...r, content: null },
    ])
      assert.strictEqual(await parseRevision(bad), null);
  });

  test('where a comment sits is not a difference; what it says is', () => {
    const thread = newThread({
      id: 't',
      anchor: { start: 0, end: 2, quote: 'Te' },
      author: 'you',
      text: 'Why?',
      at: 1,
    });
    const a = contentOf('Text', { threads: [thread] });
    const moved = { ...thread, anchor: { start: 1, end: 2, quote: 'e' } };
    assert.ok(sameContent(a, { ...a, threads: [moved], updatedAt: 9 }));
    assert.ok(
      !sameContent(a, { ...a, threads: [{ ...thread, status: 'resolved' }] })
    );
    assert.ok(!sameContent(a, null));
    assert.ok(sameContent(null, null));
  });
});

describe('merging', () => {
  async function merged(
    base: Content | null,
    a: Content | null,
    b: Content | null
  ) {
    const [x, y] = [await first(a, [], 1), await first(b, [], 2)];
    const one = await mergeRevisions(base, x, y);
    assert.deepStrictEqual(await mergeRevisions(base, y, x), one);
    return one.content;
  }

  test('a changed name, label or image is kept whichever side changed it', async () => {
    const base = contentOf('x', {
      name: 'Old',
      labels: { v: 'draft', w: 'x' },
    });
    const a = { ...base, name: 'New' };
    const b = {
      ...base,
      labels: { v: 'submitted' },
      images: { 'p.png': SHA },
    };
    const r = (await merged(base, a, b))!;
    assert.strictEqual(r.name, 'New');
    assert.deepStrictEqual(r.labels, { v: 'submitted' });
    assert.deepStrictEqual(r.images, { 'p.png': SHA });
  });

  test('replies to one comment on two devices are both kept', async () => {
    const thread = newThread({
      id: 't',
      anchor: { start: 0, end: 4, quote: 'Text' },
      author: 'you',
      text: 'Why?',
      at: 1,
    });
    const reply = (text: string, n: number) =>
      contentOf('Text', {
        threads: [
          {
            ...thread,
            messages: [
              ...thread.messages,
              { author: 'you' as const, text, at: n },
            ],
            updatedAt: n,
          },
        ],
      });
    const r = await merged(
      contentOf('Text', { threads: [thread] }),
      reply('One', 2),
      reply('Two', 3)
    );
    assert.deepStrictEqual(
      r!.threads[0].messages.map((m) => m.text),
      ['Why?', 'One', 'Two']
    );
  });

  test('a merge that would break the LaTeX is made by whole lines', async () => {
    const base = contentOf('See \\emph{this one} here.\n\nEnd.\n');
    const r = await merged(
      base,
      { ...base, source: 'See \\emph{this one here.}\n\nEnd.\n' },
      { ...base, source: 'See \\emph{this} one here.\n\nThe end.\n' }
    );
    const open = [...r!.source].filter((c) => c === '{').length;
    const close = [...r!.source].filter((c) => c === '}').length;
    assert.strictEqual(open, close);
    assert.match(r!.source, /The end/);
  });

  test('a suggestion under a clash leaves its wording in a comment', async () => {
    const change: Change = {
      id: 'c',
      group: 'c',
      start: 4,
      end: 7,
      old: 'wolf',
      author: 'assistant',
      at: 1,
    };
    const base = contentOf('The cat sat.', { changes: [change] });
    const r = await merged(
      base,
      { ...base, source: 'The dog sat.' },
      { ...base, source: 'The bird sat.', changes: [{ ...change, end: 8 }] }
    );
    assert.strictEqual(r!.changes.length, 1);
    assert.match(r!.threads[0].messages[0].text, /wolf/);
  });

  test('deleted on both stays deleted', async () => {
    assert.strictEqual(await merged(contentOf('x'), null, null), null);
  });
});

describe('history', () => {
  test('finds what two revisions last shared', async () => {
    const h = new History();
    const root = await first(contentOf('1'));
    const middle = await first(contentOf('2'), [root.id], 2);
    const a = await first(contentOf('a'), [middle.id], 3);
    const b = await first(contentOf('b'), [middle.id], 4);
    const alone = await first(contentOf('c'), [], 5);
    for (const r of [root, middle, a, b, alone]) h.add(r);
    assert.strictEqual(h.base(a.id, b.id)?.source, '2');
    assert.strictEqual(h.base(a.id, alone.id), null);
    h.heads.d = a.id;
    h.acked.p = { d: middle.id };
    // Kept whole: ours and theirs. Before what both have: gone.
    const kept = h.trim('d', ['p']);
    assert.ok(!kept.some((r) => r.id === root.id));
    assert.strictEqual(h.get(b.id)?.content, undefined);
    h.add(b);
    assert.strictEqual(h.get(b.id)?.content?.source, 'b');
    assert.strictEqual(new History().trim('x', []).length, 0);
  });
});
