import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert';
import { Backfill, MemoryDone } from './backfill.ts';
import type { BackfillDeps } from './backfill.ts';

const DRAFT = {
  title: 'A claim worth keeping',
  body: 'Because.',
  quote: 'words of the abstract',
};
const answer = (drafts: unknown[] = [DRAFT]) => JSON.stringify({ drafts });

let works: { key: string; abstract: string }[];
let zettels: { tags: string[]; sources: { key: string }[] }[];
let created: Record<string, unknown>[];
let asked: string[];
let waits: number;
let reply: (content: string) => Promise<string>;
let done: MemoryDone;
let over: Partial<BackfillDeps>;

const work = (n: number, abstract = `The words of the abstract ${n}`) => ({
  key: `WORK000${n}`,
  abstract,
});

beforeEach(() => {
  works = [work(1), work(2), work(3), work(4, '')];
  zettels = [];
  created = [];
  asked = [];
  waits = 0;
  reply = async () => answer();
  done = new MemoryDone();
  over = {};
});

function job() {
  return new Backfill({
    zettels: async () => ({ ok: true, result: { zettels } }),
    library: async () => ({
      ok: true,
      result: { items: works.map((w) => ({ key: w.key, title: w.key })) },
    }),
    material: async (key) => ({
      ok: true,
      result: {
        key,
        title: key,
        creators: [],
        year: '',
        abstract: works.find((w) => w.key === key)!.abstract,
        annotations: [],
        notes: [],
      },
    }),
    ask: async (_system, content) => {
      asked.push(content);
      return reply(content);
    },
    create: async (args) => {
      created.push(args);
      return { ok: true, result: { zettel: { id: String(created.length) } } };
    },
    done,
    pause: async () => {
      waits++;
    },
    ...over,
  });
}
const state = (b: Backfill) => b.store.getState();

describe('drafting zettels for a library', () => {
  it('first says what it would do, and asks the model nothing', async () => {
    zettels = [
      { tags: ['zk/llm'], sources: [{ key: 'WORK0001' }] },
      // The author's own zettel on a work doesn't count as drafted.
      { tags: [], sources: [{ key: 'WORK0002' }] },
    ];
    await done.add('WORK0003');
    const b = job();
    await b.plan();
    assert.strictEqual(state(b).phase, 'planned');
    assert.strictEqual(state(b).works, 4);
    assert.strictEqual(state(b).todo, 2);
    assert.deepStrictEqual([asked, created], [[], []]);
  });

  it('can be tried on a few works, writing nothing', async () => {
    works = [work(4, ''), work(1), work(2), work(3), work(5)];
    const b = job();
    await b.plan();
    await b.attempt();
    assert.strictEqual(state(b).phase, 'planned');
    assert.deepStrictEqual(
      state(b).samples.map((s) => [s.work, s.drafts.length]),
      [
        ['WORK0001', 1],
        ['WORK0002', 1],
        ['WORK0003', 1],
      ]
    );
    assert.deepStrictEqual(created, []);
    assert.deepStrictEqual(await done.all(), []);
    assert.strictEqual(state(b).todo, 5);
  });

  it('drafts each work once, tagged, with a pause between', async () => {
    const b = job();
    await b.plan();
    await b.run();
    const s = state(b);
    assert.strictEqual(s.phase, 'finished');
    assert.deepStrictEqual([s.checked, s.made, s.empty, s.todo], [4, 3, 1, 1]);
    assert.deepStrictEqual(created[0], {
      title: DRAFT.title,
      body: DRAFT.body,
      sources: ['WORK0001'],
      tags: ['zk/llm'],
    });
    assert.strictEqual(waits, 3);
    // Again: only the work with nothing to read is looked at.
    asked = [];
    await b.plan();
    assert.strictEqual(state(b).todo, 1);
    await b.run();
    assert.deepStrictEqual(asked, []);
    // It has notes now.
    works[3].abstract = 'The words of the abstract at last';
    await b.plan();
    await b.run();
    assert.strictEqual(asked.length, 1);
  });

  it('stops when asked, and goes on from there', async () => {
    const b = job();
    reply = async (content) => {
      if (content.includes('WORK0002')) {
        b.stop();
        throw new Error('aborted');
      }
      return answer();
    };
    await b.plan();
    await b.run();
    assert.strictEqual(state(b).phase, 'stopped');
    assert.strictEqual(state(b).message, '');
    assert.strictEqual(created.length, 1);
    reply = async () => answer();
    await b.plan();
    assert.strictEqual(state(b).todo, 3);
    await b.run();
    assert.strictEqual(created.length, 3);
  });

  it('passes over a bad answer, and gives up after three failures in a row', async () => {
    reply = async (content) =>
      content.includes('WORK0001') ? 'no JSON' : answer([]);
    const b = job();
    await b.plan();
    await b.run();
    assert.deepStrictEqual(
      [state(b).phase, state(b).failed, state(b).made],
      ['finished', 1, 0]
    );
    // It said there was nothing worth a note: that is an answer.
    assert.deepStrictEqual(await done.all(), ['WORK0002', 'WORK0003']);

    done = new MemoryDone();
    reply = async () => {
      throw new Error('Couldn’t reach the server.');
    };
    const down = job();
    await down.plan();
    await down.run();
    assert.strictEqual(state(down).phase, 'stopped');
    assert.match(state(down).message, /Couldn’t reach the server/);
  });

  it('stops at once when Zotero doesn’t answer', async () => {
    const no = { ok: false, message: 'Zotero isn’t running.' } as const;
    over = { library: async () => no };
    let b = job();
    await b.plan();
    assert.deepStrictEqual(
      [state(b).phase, state(b).message],
      ['idle', no.message]
    );
    over = { zettels: async () => no };
    b = job();
    await b.plan();
    assert.strictEqual(state(b).phase, 'idle');
    over = { create: async () => no };
    b = job();
    await b.plan();
    await b.run();
    assert.deepStrictEqual(
      [state(b).phase, state(b).message, asked.length],
      ['stopped', no.message, 1]
    );
    assert.deepStrictEqual(await done.all(), []);
    over = { material: async () => no };
    b = job();
    await b.plan();
    await b.attempt();
    assert.strictEqual(state(b).message, no.message);
    await b.run();
    assert.strictEqual(state(b).phase, 'stopped');
  });
});
