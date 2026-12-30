import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert';
import { MemoryLinks, ZettelsController } from './zettels-controller.ts';
import type { ZettelsDeps } from './zettels-controller.ts';
import type { ZettelNode } from '../../zotero-plugin/src/protocol.ts';

const z = (id: string, tags: string[] = [], links: string[] = []) =>
  ({
    id,
    key: `KEY${id}`,
    title: `Title ${id}`,
    body: '',
    tags,
    links,
    sources: [],
  }) satisfies ZettelNode;

const DOC =
  '\\begin{document}\nA first paragraph.\n\nA second one.\n\\end{document}';

let calls: unknown[];
let answer: Awaited<ReturnType<ZettelsDeps['list']>>;
let refuse: string | null;
let links: MemoryLinks;
let c: ZettelsController;

beforeEach(() => {
  calls = [];
  answer = {
    ok: true,
    result: {
      zettels: [
        z('1', [], ['2']),
        z('1a', ['zk/inbox', 'x']),
        z('2', [], ['1']),
      ],
    },
  };
  refuse = null;
  links = new MemoryLinks();
  const reply = async (...call: unknown[]) => {
    calls.push(call);
    return refuse
      ? ({ ok: false, message: refuse } as const)
      : ({ ok: true, result: {} } as const);
  };
  c = new ZettelsController({
    list: async () => answer,
    call: (name, args) => reply(name, args),
    reject: (key) => reply('reject', key),
    links,
    saveDelay: 0,
  });
});

const state = () => c.store.getState();
const byId = (id: string) => state().zettels.find((x) => x.id === id);

describe('the zettels', () => {
  it('are loaded, with what went wrong if they can’t be', async () => {
    assert.strictEqual(state().status, 'idle');
    const loading = c.load();
    assert.strictEqual(state().status, 'loading');
    await loading;
    assert.strictEqual(state().status, 'ready');
    assert.strictEqual(state().zettels.length, 3);
    assert.deepStrictEqual(
      c.inbox().map((x) => x.id),
      ['1a']
    );
    answer = { ok: false, message: 'Zotero isn’t running.' };
    await c.load();
    assert.strictEqual(state().status, 'failed');
    assert.strictEqual(state().message, 'Zotero isn’t running.');
    // The ones it had stay readable.
    assert.strictEqual(state().zettels.length, 3);
    answer = { ok: true, result: null };
    await c.load();
    assert.strictEqual(state().status, 'failed');
  });

  it('leave the inbox accepted, or for the trash', async () => {
    await c.load();
    await c.accept(byId('1a')!);
    assert.deepStrictEqual(calls, [
      ['zettel_tag', { id: '1a', remove: ['zk/inbox'] }],
    ]);
    assert.deepStrictEqual(byId('1a')!.tags, ['x']);
    await c.load();
    await c.reject(byId('1a')!);
    assert.deepStrictEqual(calls[1], ['reject', 'KEY1a']);
    assert.strictEqual(byId('1a'), undefined);
  });

  it('stay as they are when Zotero refuses, and say why', async () => {
    await c.load();
    refuse = 'No zettel 1a.';
    await c.accept(byId('1a')!);
    await c.reject(byId('1a')!);
    assert.deepStrictEqual(byId('1a')!.tags, ['zk/inbox', 'x']);
    assert.strictEqual(state().message, 'No zettel 1a.');
    refuse = null;
    await c.accept(byId('1a')!);
    assert.strictEqual(state().message, '');
  });

  it('are linked and unlinked both ways', async () => {
    await c.load();
    await c.relate('1', '1a', true);
    assert.deepStrictEqual(calls, [['zettel_link', { id: '1', zettel: '1a' }]]);
    assert.deepStrictEqual(byId('1')!.links, ['1a', '2']);
    assert.deepStrictEqual(byId('1a')!.links, ['1']);
    await c.relate('2', '1', false);
    assert.deepStrictEqual(calls[1], [
      'zettel_unlink',
      { id: '2', zettel: '1' },
    ]);
    assert.deepStrictEqual(byId('1')!.links, ['1a']);
    assert.deepStrictEqual(byId('2')!.links, []);
  });
});

describe('a paragraph’s zettels', () => {
  const at = DOC.indexOf('second');

  it('are kept per document, and follow its text', async () => {
    await c.openDocument('d1', DOC);
    assert.strictEqual(c.linkParagraph(z('1'), at), true);
    assert.strictEqual(c.linkParagraph(z('1'), 0), false);
    assert.deepStrictEqual(
      c.linksHere(at).map((l) => l.key),
      ['KEY1']
    );
    const longer = DOC.replace('first', 'very first');
    c.textChanged('d1', longer);
    assert.strictEqual(c.linksHere(at).length, 0);
    assert.strictEqual(c.linksHere(at + 5).length, 1);
    // Another document's text says nothing about this one's links.
    c.textChanged('d2', 'x');
    await c.openDocument('d2', 'x');
    assert.deepStrictEqual(state().links, []);
    // Changed while closed: found again by its words.
    await c.openDocument('d1', DOC.replace('first', '1st'));
    assert.strictEqual(state().links[0].anchor.quote, 'A second one.');
    c.unlinkParagraph(state().links[0]);
    await c.flush();
    assert.strictEqual(await links.get('d1'), undefined);
  });

  it('are saved after a pause, and forgotten with the document', async () => {
    await c.openDocument('d1', DOC);
    c.linkParagraph(z('1'), at);
    await new Promise((r) => setTimeout(r, 5));
    assert.strictEqual(((await links.get('d1')) as unknown[]).length, 1);
    await c.forget('d1');
    assert.strictEqual(await links.get('d1'), undefined);
    assert.deepStrictEqual(state().links, []);
    await c.flush();
    assert.strictEqual(await links.get('d1'), undefined);
  });

  it('of a document closed before they were read don’t show in the next', async () => {
    await c.openDocument('d1', DOC);
    c.linkParagraph(z('1'), at);
    await c.flush();
    const first = c.openDocument('d1', DOC);
    const second = c.openDocument('d2', DOC);
    await Promise.all([first, second]);
    assert.strictEqual(state().documentId, 'd2');
    assert.deepStrictEqual(state().links, []);
  });

  it('need an open document', () => {
    assert.strictEqual(c.linkParagraph(z('1'), 0), false);
  });
});
