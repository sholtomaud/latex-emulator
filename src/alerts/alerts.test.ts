import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import type { Feed, Opportunity } from '../feeds/feed.ts';
import { Alerts, sourcesText } from './alerts.ts';

const SOURCE =
  '\\documentclass{article}\\title{Soil carbon}\\begin{document}Hi\\end{document}';
const item = (id: string, more: Partial<Opportunity> = {}): Opportunity => ({
  id,
  kind: 'grant',
  title: `Soil carbon ${id}`,
  summary: '',
  funder: '',
  country: 'EU',
  url: 'https://example.org/',
  opens: '',
  closes: '',
  forecast: false,
  amount: '',
  eligibility: [],
  added: '2027-01-01',
  ...more,
});
const source = {
  id: 'a',
  name: 'A',
  url: '',
  licence: 'CC0',
  collected: '2027-01-10T03:00:00Z',
  problem: '',
};

function setup(items: Opportunity[] | null) {
  const prefs = new Map<string, string>();
  const world = { items, asked: 0 };
  const open = () =>
    new Alerts({
      feed: async (file): Promise<Feed | null> => {
        world.asked++;
        return world.items && file === 'grants.json'
          ? {
              version: 1,
              collected: '',
              sources: [source],
              items: world.items,
            }
          : null;
      },
      today: () => '2027-01-10',
      readPref: (key) => prefs.get(key) ?? null,
      writePref: (key, value) => void prefs.set(key, value),
    });
  return { prefs, world, open };
}
const ids = (a: Alerts) => a.store.getState().matches.map((m) => m.item.id);

describe('Alerts', () => {
  test('asks for nothing until turned on, then suggests keywords and matches', async () => {
    const { world, open } = setup([
      item('a'),
      item('b', { title: 'Roads' }),
      item('c', { closes: '2027-01-09' }),
    ]);
    const a = open();
    await a.follow('doc');
    assert.equal(world.asked, 0);
    await a.setOn(true, SOURCE);
    const state = a.store.getState();
    assert.equal(state.words, 'soil carbon');
    assert.deepEqual(ids(a), ['a']);
    assert.equal(state.status, '1 match.');
    // All of it is new the first time, so none is marked.
    assert.equal(state.fresh, 0);
    await a.setOn(false, SOURCE);
    assert.deepEqual(ids(a), []);
  });

  test('next time, what was listed since is new until it is seen', async () => {
    const { world, open } = setup([item('a')]);
    const first = open();
    await first.follow('doc');
    await first.setOn(true, SOURCE);

    world.items = [item('a'), item('b', { added: '2027-01-09' })];
    const second = open();
    await second.follow('doc');
    assert.equal(second.store.getState().fresh, 1);
    second.markSeen();
    assert.equal(second.store.getState().fresh, 0);
    // Still marked while it is on the screen, also after a change.
    second.choose({ country: 'EU' });
    assert.equal(second.store.getState().fresh, 0);
    assert.equal(second.store.getState().seen, '2027-01-01');

    const third = open();
    await third.follow('doc');
    assert.equal(third.store.getState().fresh, 0);
    assert.equal(third.store.getState().seen, '2027-01-09');
    assert.equal(third.store.getState().country, 'EU');
  });

  test('narrows by kind and country, and hides for good', async () => {
    const { open } = setup([
      item('a'),
      item('b', { kind: 'tender', country: 'GB' }),
      item('c', { kind: 'fellowship' }),
      item('d', { kind: 'prize' }),
    ]);
    const a = open();
    await a.follow('doc');
    await a.setOn(true, SOURCE);
    a.choose({ show: 'tenders' });
    assert.deepEqual(ids(a), ['b']);
    a.choose({ country: 'EU' });
    assert.equal(
      a.store.getState().status,
      'Nothing open matches. Try fewer or broader keywords.'
    );
    a.choose({ show: 'people' });
    assert.deepEqual(ids(a), ['c']);
    a.choose({ show: 'funding' });
    a.hide('a');
    assert.deepEqual(ids(a), ['d']);
    const again = open();
    await again.follow('doc');
    again.choose({ show: 'all', country: '' });
    assert.deepEqual(ids(again).sort(), ['b', 'c', 'd']);
    again.choose({ words: ' , ' });
    assert.equal(
      again.store.getState().status,
      'Write a few keywords to look for.'
    );
  });

  test('shows the best thirty', async () => {
    const { open } = setup(
      Array.from({ length: 40 }, (_, i) => item(String(i)))
    );
    const a = open();
    await a.follow('doc');
    await a.setOn(true, SOURCE);
    assert.equal(ids(a).length, 30);
    assert.equal(a.store.getState().status, 'The best 30 of 40 matches.');
  });

  test('says when the feeds can’t be read, and when there is nothing to go on', async () => {
    const { open } = setup(null);
    const a = open();
    a.markSeen();
    a.hide('x');
    await a.follow('doc');
    await a.setOn(true, '');
    assert.match(a.store.getState().status, /can’t be reached/);
    a.suggest('');
    assert.match(a.store.getState().status, /title or an abstract/);
  });

  test('a document closed meanwhile gets no results, and broken settings none', async () => {
    const { prefs, open } = setup([item('a')]);
    const a = open();
    await a.follow('doc');
    const on = a.setOn(true, SOURCE);
    await a.follow('other');
    await on;
    assert.deepEqual(ids(a), []);
    await a.follow('other');
    prefs.set('alerts', 'nonsense');
    const b = open();
    await b.follow('doc');
    assert.equal(b.store.getState().on, false);
    prefs.set('alerts', '3');
    await b.follow('third');
    assert.equal(b.store.getState().words, '');
  });
});

test('sourcesText says where the list is from, and when it is old', () => {
  assert.equal(
    sourcesText(
      [
        source,
        { ...source, name: 'B', collected: '2027-01-01T03:00:00Z' },
        { ...source, name: 'C', collected: '' },
      ],
      '2027-01-10'
    ),
    'A (CC0); B (CC0, last read 9 days ago); C (CC0, not read yet)'
  );
});
