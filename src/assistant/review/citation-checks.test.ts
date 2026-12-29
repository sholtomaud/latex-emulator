import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CitationChecks } from './citation-checks.ts';
import { MemoryReviewed } from './review-controller.ts';
import {
  CommentsController,
  MemoryThreads,
} from '../../comments/comments-controller.ts';

const BIB = `@article{good, author={A, A}, title={Good}, year={2001}, doi={10.1000/good}}
@article{bad, author={B, B}, title={Bad}, year={2002}, doi={10.1000/bad}}
@article{gone, author={C, C}, title={RETRACTED: Gone}, year={2003}}`;
const S1 = 'Plants need light \\cite{good}.';
const S2 = 'Rocks need light \\cite{bad}.';
const doc = (...s: string[]) =>
  `\\begin{document}\n${s.join('\n\n')}\n\\end{document}\n`;
const NOT_FOUND = '{"verdict":"not_found","reason":"It is about soil."}';

async function make(
  o: {
    source?: string;
    problem?: string | null;
    retracted?: string[];
    crossref?: number;
    fulltext?: boolean;
    reply?: (message: string) => Promise<string>;
  } = {}
) {
  let n = 0;
  let source = o.source ?? doc(S1, S2);
  const comments = new CommentsController({
    store: new MemoryThreads(),
    newId: () => `t${++n}`,
    now: () => 1,
  });
  await comments.openDocument('d', source);
  const asked: string[] = [];
  const dois: string[] = [];
  const state = { fulltext: o.fulltext ?? true };
  const checks = new CitationChecks({
    document: () => ({ id: comments.store.getState().documentId!, source }),
    sources: () => ({ references: BIB }),
    comments,
    checked: new MemoryReviewed(),
    problem: () => o.problem ?? null,
    zotero: async (name, args) => {
      if (name === 'search_items')
        return {
          ok: true,
          result: { items: [{ key: 'K', title: String(args.query) }] },
        };
      if (name === 'get_fulltext')
        return state.fulltext
          ? { ok: true, result: { parts: [{ text: 'Some text.', page: 1 }] } }
          : { ok: false, message: 'no text' };
      return { ok: true, result: {} };
    },
    fetch: async (url) => {
      dois.push(url.split('/works/')[1]);
      const hit = (o.retracted ?? []).some((d) => url.endsWith(d));
      return new Response(
        JSON.stringify({
          message: hit
            ? { 'updated-by': [{ type: 'retraction', source: 'publisher' }] }
            : {},
        }),
        { status: o.crossref ?? 200 }
      );
    },
    ask: async (_system, message, signal) => {
      asked.push(message);
      const answer = o.reply
        ? await o.reply(message)
        : message.includes('check: bad')
          ? NOT_FOUND
          : '{"verdict":"supported"}';
      if (signal.aborted) throw new Error('aborted');
      return answer;
    },
  });
  const threads = () =>
    comments.store
      .getState()
      .threads.map((t) => [t.anchor.quote, t.messages[0].text, t.status]);
  const edit = (from: string, to: string) => {
    const offset = source.indexOf(from);
    source = source.replace(from, to);
    comments.applyEdits(
      [{ offset, removed: from.length, inserted: to.length }],
      source
    );
  };
  const status = () => checks.store.getState().status;
  return { checks, comments, asked, dois, threads, edit, status, state };
}

test('a claim its source doesn’t support gets a comment on its sentence', async () => {
  const t = await make();
  await t.checks.run();
  assert.equal(t.asked.length, 2);
  assert.deepEqual(t.dois, ['10.1000/good', '10.1000/bad']);
  const [[quote, text]] = t.threads();
  assert.equal(t.threads().length, 1);
  assert.equal(quote, S2);
  assert.match(text, /^Citation check \(bad\): nothing I read/);
  assert.equal(t.checks.store.getState().running, false);
  assert.equal(t.status(), 'Checked 2 citations: 1 comment left. 1 supported.');
});

test('unchanged claims aren’t sent again; an edited one is, and its thread is answered', async () => {
  const t = await make();
  await t.checks.run();
  await t.checks.run();
  assert.equal(t.asked.length, 2);
  assert.match(t.status(), /2 unchanged since the last check/);
  // Still wrong: a reply in the same thread, not a second thread.
  t.edit('Rocks need', 'Stones need');
  await t.checks.run();
  assert.equal(t.asked.length, 3);
  let [thread] = t.comments.store.getState().threads;
  assert.equal(t.threads().length, 1);
  assert.equal(thread.messages.length, 2);
  await t.checks.run();
  assert.equal(t.asked.length, 3);
});

test('a claim put right resolves the checker’s own thread', async () => {
  let ok = false;
  const t = await make({
    source: doc(S2),
    reply: async () => (ok ? '{"verdict":"supported"}' : NOT_FOUND),
  });
  await t.checks.run();
  ok = true;
  t.edit('Rocks need', 'Plants need');
  await t.checks.run();
  assert.equal(t.threads()[0][2], 'resolved');
});

test('more to read than last time: checked again', async () => {
  const t = await make({ source: doc(S1), fulltext: false });
  await t.checks.run();
  // Only the bibliographic data: nothing to judge by, so nothing is sent.
  assert.equal(t.asked.length, 0);
  assert.match(t.status(), /1 with no text or abstract to read/);
  t.state.fulltext = true;
  await t.checks.run();
  assert.equal(t.asked.length, 1);
});

test('retracted works are flagged once each, by Crossref or their own title', async () => {
  const t = await make({
    source: doc(S1, 'Again \\cite{good} they do need it.', 'So \\cite{gone}.'),
    retracted: ['good'],
  });
  await t.checks.run();
  await t.checks.run();
  assert.deepEqual(
    t.threads().map(([quote, text]) => [quote, text.slice(0, 60)]),
    [
      [S1, 'Retraction check (good): this work has been retracted (accor'],
      [
        'So \\cite{gone}.',
        'Retraction check (gone): its title in your library says this',
      ],
    ]
  );
  // The author resolved it: not raised again.
  await t.comments.resolve('t1', true, 'you');
  await t.checks.run();
  assert.equal(t.threads().length, 2);
});

test('without a model that may read the document, only retractions are checked, and it says so', async () => {
  const t = await make({
    problem: 'Let the assistant read this document.',
    retracted: ['bad'],
  });
  await t.checks.run();
  assert.equal(t.asked.length, 0);
  assert.equal(t.threads().length, 1);
  assert.equal(
    t.status(),
    'Checked 2 citations for retractions only: 1 comment left. Let the assistant read this document.'
  );
});

test('Crossref not answering is said, not taken for “not retracted”', async () => {
  const t = await make({ crossref: 500 });
  await t.checks.run();
  assert.match(t.status(), /Couldn’t check 2 works for retractions/);
});

test('works not in the library are counted, not guessed at; no citations says so', async () => {
  const t = await make({ source: doc('Who \\cite{nobody} knows.') });
  await t.checks.run();
  assert.equal(t.asked.length, 0);
  assert.match(t.status(), /1 not in your references/);
  const none = await make({ source: doc('Nothing here.') });
  await none.checks.run();
  assert.equal(none.status(), 'This document cites nothing yet.');
});

test('checking retractions only also says which works it doesn’t know', async () => {
  const t = await make({
    source: doc('Who \\cite{nobody} knows.'),
    problem: 'No model.',
  });
  await t.checks.run();
  assert.equal(
    t.status(),
    'Checked 1 citation for retractions only: 0 comments left. 1 not in your references. No model.'
  );
});

test('asked for retractions only, it reads no source and asks no model', async () => {
  const t = await make({ retracted: ['bad'] });
  assert.equal(
    await t.checks.run({ retractionsOnly: true }),
    'Checked 2 citations for retractions only: 1 comment left.'
  );
  assert.equal(t.asked.length, 0);
});

test('a model that fails stops the run and says why; what was done is kept', async () => {
  const t = await make({
    reply: async (m) => {
      if (m.includes('check: bad')) throw new Error('HTTP 401');
      return '{"verdict":"supported"}';
    },
  });
  await t.checks.run();
  assert.match(t.status(), /^Stopped after 1 of 2 citations: HTTP 401/);
  await t.checks.run();
  assert.equal(t.asked.length, 3);
});

test('stop, and switching documents: no comment lands afterwards', async () => {
  let release: (reply: string) => void = () => {};
  const held = () => new Promise<string>((r) => (release = r));
  const t = await make({ source: doc(S2), reply: held });
  const run = t.checks.run();
  while (!t.asked.length) await new Promise((r) => setImmediate(r));
  assert.match(t.status(), /Checking citation 1 of 1…/);
  t.checks.stop();
  release(NOT_FOUND);
  await run;
  assert.equal(t.threads().length, 0);
  assert.match(t.status(), /^Stopped after 0 of 1 citation\b/);

  const again = t.checks.run();
  while (t.asked.length < 2) await new Promise((r) => setImmediate(r));
  await t.comments.openDocument('other', 'x');
  t.checks.documentChanged('other');
  release(NOT_FOUND);
  await again;
  assert.equal(t.threads().length, 0);
  assert.equal(t.status(), '');
});

test('a sentence edited while being checked gets no comment', async () => {
  let release: (reply: string) => void = () => {};
  const t = await make({
    source: doc(S2),
    reply: () => new Promise<string>((r) => (release = r)),
  });
  const run = t.checks.run();
  while (!t.asked.length) await new Promise((r) => setImmediate(r));
  t.edit('Rocks', 'Plants');
  release(NOT_FOUND);
  await run;
  assert.equal(t.threads().length, 0);
});
