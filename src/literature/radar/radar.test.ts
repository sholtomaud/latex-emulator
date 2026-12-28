import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { Radar } from './radar.ts';
import type { RadarDeps } from './radar.ts';

const doc = (
  title: string
) => `\\documentclass{article}\\title{${title}}\\author{Me Self}
\\begin{document}\\begin{abstract}Plants grow in light.\\end{abstract}\\end{document}`;
const work = (title: string, over = {}) => ({
  display_name: title,
  doi: `https://doi.org/10.1000/${title.length}`,
  publication_year: 2026,
  authorships: [
    {
      author: { display_name: 'Ann Lee', orcid: '0000-0001-2345-6789' },
      institutions: [{ display_name: 'MIT' }],
    },
  ],
  abstract_inverted_index: { Plants: [0], grow: [1], in: [2], 'light.': [3] },
  ...over,
});

const make = (over: Partial<RadarDeps> = {}) => {
  const asked: string[] = [];
  const urls: string[] = [];
  const prefs = new Map<string, string>();
  const timers: (() => void)[] = [];
  const at = { time: Date.parse('2026-12-28T00:00:00Z') };
  const current = { source: doc('Plant growth in light') };
  const deps: RadarDeps = {
    source: () => current.source,
    fetch: async (url) => {
      urls.push(url);
      return new Response(
        JSON.stringify(
          url.includes('openalex')
            ? {
                results: [
                  work('Light grows plants'),
                  work('Rocks'),
                  // The author's own preprint of this paper.
                  work('Plant growth in light', {
                    authorships: [{ author: { display_name: 'M. Self' } }],
                  }),
                ],
              }
            : {}
        )
      );
    },
    keys: () => ({}),
    modelProblem: () => null,
    model: () => 'M',
    ask: async (system, message) => {
      asked.push(message);
      return system.includes('"queries"')
        ? '{"queries":["plant light"]}'
        : '{"papers":[{"n":1,"relation":"same","quote":"Plants grow in light.","why":"It found this."},{"n":2,"relation":"other","why":"No."}]}';
    },
    now: () => at.time,
    later: (run) => {
      timers.push(run);
      return () => {
        const i = timers.indexOf(run);
        if (i >= 0) timers.splice(i, 1);
      };
    },
    readPref: (k) => prefs.get(k) ?? null,
    writePref: (k, v) => void prefs.set(k, v),
    ...over,
  };
  const radar = new Radar(deps);
  radar.follow('d1', current.source);
  const fire = async () => {
    for (const t of timers.splice(0)) t();
    await radar.idle();
  };
  return { radar, deps, asked, urls, current, at, timers, fire };
};

describe('Radar', () => {
  test('off until the author switches it on; then it looks once', async () => {
    const { radar, urls, fire } = make();
    radar.documentEdited();
    await fire();
    assert.deepEqual(urls, []);
    radar.setOn(true);
    await radar.idle();
    const s = radar.store.getState();
    assert.equal(s.on, true);
    assert.deepEqual(
      s.found.map((f) => [f.paper.title, f.relation]),
      [['Light grows plants', 'same']]
    );
    assert.equal(s.found[0].quote, 'Plants grow in light.');
    assert.equal(s.judged, true);
    assert.deepEqual(s.searched, ['plant light']);
    assert.equal(s.people.people[0].name, 'Ann Lee');
    assert.match(s.status, /^1 paper close to yours/);
  });
  test('only the words of the searches reach the indexes', async () => {
    const { radar, urls } = make();
    await radar.look();
    assert.ok(urls.length > 2);
    for (const u of urls) assert.match(decodeURIComponent(u), /plant.light/);
    // One of them asks for the last years alone.
    assert.ok(
      urls.some((u) => decodeURIComponent(u).includes('publication_year:>2024'))
    );
  });
  test('not allowed to read the document: by words, and no verdicts', async () => {
    const { radar, asked } = make({ modelProblem: () => 'Allow it first.' });
    await radar.look();
    const s = radar.store.getState();
    assert.deepEqual(asked, []);
    assert.equal(s.judged, false);
    assert.ok(s.found.length >= 1);
    assert.ok(s.found.every((f) => f.relation === 'near'));
    assert.match(s.status, /Allow it first\.$/);
  });
  test('a model that fails is the same, with its reason', async () => {
    const { radar } = make({
      ask: async () => {
        throw new Error('No credit.');
      },
    });
    await radar.look();
    assert.equal(radar.store.getState().judged, false);
    assert.match(
      radar.store.getState().status,
      /M couldn’t compare them: No credit\.$/
    );
  });
  test('looks again after a pause, when the topic changed, and not too often', async () => {
    const { radar, urls, current, at, timers, fire } = make();
    radar.setOn(true);
    await radar.idle();
    const once = urls.length;
    radar.documentEdited();
    radar.documentEdited();
    assert.equal(timers.length, 1);
    await fire();
    assert.equal(urls.length, once, 'the same topic');
    current.source = doc('Plant growth in shade');
    radar.documentEdited();
    await fire();
    assert.equal(urls.length, once, 'too soon');
    at.time += 11 * 60_000;
    radar.documentEdited();
    await fire();
    assert.ok(urls.length > once);
    radar.setOn(false);
    current.source = doc('Plant growth in dark');
    at.time += 11 * 60_000;
    radar.documentEdited();
    await fire();
    assert.equal(radar.store.getState().on, false);
  });
  test('the choices are kept for each document', async () => {
    const { radar, deps, current } = make();
    radar.setOn(true);
    radar.setStance('replication');
    await radar.idle();
    radar.follow('d2', current.source);
    assert.equal(radar.store.getState().on, false);
    assert.equal(radar.store.getState().stance, 'new');
    assert.deepEqual(radar.store.getState().found, []);
    const again = new Radar(deps);
    again.follow('d1', current.source);
    assert.equal(again.store.getState().on, true);
    assert.equal(again.store.getState().stance, 'replication');
  });
  test('a document that says it is a replication starts as one', () => {
    const { radar, current } = make();
    current.source = doc('A replication of plant growth');
    radar.follow('d3', current.source);
    assert.equal(radar.store.getState().stance, 'replication');
  });
  test('replicating a paper: its data and code are looked for', async () => {
    const { radar, urls } = make();
    await radar.look();
    const { paper } = radar.store.getState().found[0];
    await radar.replicate(paper);
    const s = radar.store.getState();
    assert.equal(s.stance, 'replication');
    assert.equal(s.original?.paper, paper);
    assert.deepEqual(s.original?.materials, []);
    assert.ok(urls.at(-1)?.startsWith('https://api.datacite.org/'));
    radar.setStance('new');
    assert.equal(radar.store.getState().original, null);
  });
  test('switching documents, or stopping, drops a search under way', async () => {
    const { radar, current } = make();
    const looking = radar.look();
    radar.follow('d2', current.source);
    await looking;
    assert.deepEqual(radar.store.getState().found, []);
    const again = radar.look();
    radar.stop();
    await again;
    assert.equal(radar.store.getState().status, 'Stopped.');
    assert.equal(radar.store.getState().running, false);
  });
  test('nothing to go on, and nothing found', async () => {
    const { radar, current } = make({ fetch: async () => new Response('{}') });
    await radar.look();
    assert.equal(radar.store.getState().status, 'Nothing close to it found.');
    current.source = '';
    await radar.look();
    assert.match(radar.store.getState().status, /title or an abstract/);
  });
});
