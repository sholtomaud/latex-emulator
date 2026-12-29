import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  CommentsController,
  MemoryThreads,
} from '../../comments/comments-controller.ts';
import type { Paper } from '../../literature/paper.ts';
import type { IndexedPaper } from '../../literature/recall/recall.ts';
import { Originality } from './originality.ts';

const COPIED =
  'the growth of a farm depends on the fertiliser that reaches its driest fields';
const TEXT = `Here ${COPIED} \\cite{lee, kim}.`;
const BIB = `@article{lee, title={Farms}, author={Lee, A.}, year=2001, doi={10.1000/LEE}}
@article{kim, title={Fields}, author={Kim, B.}, year=1999, abstract={Fields are dry.}}`;
const paper = (over: Partial<IndexedPaper> = {}): IndexedPaper => ({
  key: 'lee',
  title: 'Farms',
  authors: 'Lee',
  year: '2001',
  basis: 'text',
  source: '',
  passages: [{ text: `So ${COPIED}.`, page: 4 }],
  ...over,
});

async function make(
  o: {
    papers?: IndexedPaper[];
    bib?: string;
    related?: Paper[];
    fetch?: () => Promise<Response>;
    pause?: () => void;
    unreadable?: boolean;
  } = {}
) {
  let source = TEXT;
  let id = 'd';
  let n = 0;
  const urls: string[] = [];
  const comments = new CommentsController({
    store: new MemoryThreads(),
    newId: () => `t${++n}`,
    now: () => 1,
  });
  await comments.openDocument('d', source);
  const check = new Originality({
    document: () => ({ id, source }),
    sources: () => ({ refs: o.bib ?? BIB }),
    papers: async () => {
      if (o.unreadable) throw new Error('No room.');
      return o.papers ?? [paper()];
    },
    related: () => o.related ?? [],
    comments,
    fetch: (url) => {
      urls.push(url);
      return o.fetch?.() ?? Promise.resolve(Response.json({ results: [] }));
    },
    keys: () => ({}),
    pause: async () => o.pause?.(),
  });
  return {
    check,
    comments,
    urls,
    status: () => check.store.getState().status,
    threads: () =>
      comments.store
        .getState()
        .threads.map((t) => [t.messages[0].text.slice(0, 60), t.status]),
    edit: (from: string, to: string) => {
      const start = source.indexOf(from);
      source = source.replace(from, () => to);
      comments.applyEdits(
        [{ offset: start, removed: from.length, inserted: to.length }],
        source
      );
    },
    close: () => {
      id = 'e';
      check.documentChanged('e');
    },
  };
}

describe('Originality', () => {
  test('comments once on what a paper shares, and resolves it when put right', async () => {
    const t = await make();
    await t.check.run();
    const text = 'Originality: These 14 words are also in Lee 2001 (page 4 of ';
    assert.deepEqual(t.threads(), [[text, 'open']]);
    assert.equal(
      t.status(),
      'Compared with 2 papers, 1 with its full text: 1 passage to look at.'
    );
    // The index has it, and the .bib has the other's abstract: nothing is sent.
    assert.deepEqual(t.urls, []);
    await t.check.run();
    assert.deepEqual(t.threads(), [[text, 'open']]);
    t.edit('Here the', 'Here ``the');
    t.edit('fields', "fields''");
    await t.check.run();
    assert.deepEqual(t.threads(), [[text, 'resolved']]);
    assert.match(t.status(), /no shared passages that aren’t quoted and cited/);
  });

  test('one the author resolved isn’t raised again', async () => {
    const t = await make();
    await t.check.run();
    await t.comments.resolve('t1', true, 'you');
    await t.check.run();
    assert.equal(t.threads().length, 1);
    assert.match(t.status(), /no shared passages/);
  });

  test('gets a cited work’s abstract by its DOI, and only that is sent', async () => {
    const words = COPIED.split(' ');
    const t = await make({
      papers: [],
      fetch: async () =>
        Response.json({
          results: [
            {
              display_name: 'Farms',
              doi: 'https://doi.org/10.1000/lee',
              abstract_inverted_index: Object.fromEntries(
                [...new Set(words)].map((w) => [
                  w,
                  words.flatMap((x, i) => (x === w ? [i] : [])),
                ])
              ),
            },
          ],
        }),
    });
    await t.check.run();
    assert.equal(t.urls.length, 1);
    const { searchParams } = new URL(t.urls[0]);
    assert.equal(searchParams.get('filter'), 'doi:10.1000/lee');
    assert.match(t.threads()[0][0], /in Lee 2001, which/);
  });

  test('compares with related papers too, and says when OpenAlex is silent', async () => {
    const t = await make({
      papers: [],
      related: [
        {
          title: 'Near',
          authors: [{ name: 'Ann Poe' }],
          year: '2020',
          doi: '10.1000/poe',
          abstract: `${COPIED}.`,
        } as Paper,
      ],
      fetch: async () => new Response('', { status: 503 }),
    });
    await t.check.run();
    assert.match(t.threads()[0][0], /in Poe 2020\. If/);
    assert.match(t.status(), /OpenAlex didn’t answer/);
  });

  test('with nothing to compare with, says what to do', async () => {
    const t = await make({ papers: [], bib: '' });
    await t.check.run();
    assert.match(t.status(), /Index my papers/);
  });

  test('stopping, closing and editing meanwhile leave no comment', async () => {
    const stopped = await make({ pause: () => stopped.check.stop() });
    await stopped.check.run();
    assert.equal(stopped.status(), 'Stopped.');
    const closed = await make({ pause: () => closed.close() });
    await closed.check.run();
    assert.equal(closed.status(), '');
    const edited = await make({ pause: () => edited.edit('Here', 'There') });
    await edited.check.run();
    assert.match(edited.status(), /changed meanwhile/);
    for (const t of [stopped, closed, edited])
      assert.deepEqual(t.threads(), []);
  });

  test('an index that can’t be read stops it, saying why', async () => {
    const t = await make({ unreadable: true });
    await t.check.run();
    assert.equal(t.status(), 'Stopped: No room.');
  });
});
