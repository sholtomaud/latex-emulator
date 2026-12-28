import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { IPCC, ODUM, fakePort } from './fake-port.ts';
import { addItem, decide } from './library-tools.ts';
import type { PortItem } from './port.ts';
import { runTool } from './tools.ts';

const COPY = { ...ODUM, key: 'COPY2345', tags: [] };
const MARK = {
  key: 'MARK2345',
  type: 'highlight',
  text: 'Emergy is < energy memory',
  comment: 'Really?',
  pageLabel: '12',
  tags: [],
};

const setup = (items: PortItem[] = [ODUM, IPCC, COPY]) => {
  const port = fakePort(structuredClone(items), [], [], {
    annotations: { PDFK2345: [MARK], LOST2345: [{ ...MARK, key: 'LOSTMARK' }] },
  });
  const run = (name: string, args: object) =>
    runTool(port, name, args, 'Claude Code') as Promise<
      Record<string, unknown>
    >;
  const field = async (key: string, name: string) =>
    (await port.getItem(key))?.fields[name];
  return { port, run, field };
};
const fix = (changes: object[], key = ODUM.key) => ({
  key,
  changes,
  reason: 'The title page says so.',
});

describe('suggesting (ADR 0024 §8)', () => {
  it('a fix waits: the item changes only when the user accepts', async () => {
    const { port, run, field } = setup();
    const made = await run(
      'suggest_fix',
      fix([
        { field: 'date', value: '1995' },
        { field: 'DOI', value: '10.1/x' },
        { field: 'publisher', value: 'Wiley' }, // as it is
      ])
    );
    assert.equal(made.status, 'waiting for the user');
    assert.equal(await field(ODUM.key, 'date'), '1996');
    const [s] = port.suggestions();
    assert.ok(s.kind === 'fix');
    assert.deepEqual(s.changes, [
      { field: 'date', from: '1996', to: '1995' },
      { field: 'DOI', from: '', to: '10.1/x' },
    ]);
    assert.equal(s.by, 'Claude Code');
    assert.match(s.title, /^Environmental Accounting/);
    assert.deepEqual(await decide(port, s.id, true), { suggestions: [] });
    assert.equal(await field(ODUM.key, 'date'), '1995');
    assert.equal(await field(ODUM.key, 'DOI'), '10.1/x');
  });

  it('rejected: nothing changes', async () => {
    const { port, run, field } = setup();
    await run('suggest_fix', fix([{ field: 'date', value: '1995' }]));
    await decide(port, port.suggestions()[0].id, false);
    assert.equal(await field(ODUM.key, 'date'), '1996');
    assert.deepEqual(port.suggestions(), []);
  });

  it('never over a change the user made since', async () => {
    const { port, run, field } = setup();
    await run('suggest_fix', fix([{ field: 'date', value: '1995' }]));
    await port.setFields(ODUM.key, { date: '1997' });
    const [{ id }] = port.suggestions();
    await assert.rejects(decide(port, id, true), /has changed since/);
    assert.equal(await field(ODUM.key, 'date'), '1997');
    assert.equal(port.suggestions().length, 1);
  });

  it('refuses what can’t be, and says the same thing once', async () => {
    const { port, run } = setup();
    await assert.rejects(
      run('suggest_fix', fix([{ field: 'volume', value: '1' }])),
      /A book has no field volume/
    );
    await assert.rejects(
      run('suggest_fix', fix([{ field: 'date', value: ' 1996 ' }])),
      /nothing to change/
    );
    await assert.rejects(
      run('suggest_fix', fix([{ field: 'date', value: 'x' }], 'NONE2345')),
      /No item NONE2345/
    );
    const again = fix([{ field: 'date', value: '1995' }]);
    const first = await run('suggest_fix', again);
    assert.deepEqual(await run('suggest_fix', again), {
      suggestion: first.suggestion,
      status: 'already waiting',
    });
    const [s] = port.suggestions();
    port.saveSuggestions(Array.from({ length: 200 }, () => s));
    await assert.rejects(
      run('suggest_fix', fix([{ field: 'date', value: '1994' }])),
      /200 suggestions are waiting/
    );
  });

  it('duplicates are merged when the user accepts', async () => {
    const { port, run } = setup();
    const merge = (keep: string, duplicates: string[]) =>
      run('suggest_merge', { keep, duplicates, reason: 'Same ISBN.' });
    await assert.rejects(merge(ODUM.key, [IPCC.key]), /of one type only/);
    await assert.rejects(merge(ODUM.key, [ODUM.key]), /its own duplicate/);
    await assert.rejects(merge(ODUM.key, []), /Give the duplicates/);
    await merge(ODUM.key, [COPY.key, COPY.key]);
    assert.ok(await port.getItem(COPY.key));
    await decide(port, port.suggestions()[0].id, true);
    assert.equal(await port.getItem(COPY.key), null);
    assert.ok(port.calls.includes(`merge ${ODUM.key} ${COPY.key}`));
  });
});

describe('notes', () => {
  it('under an item, marked and signed', async () => {
    const { port, run } = setup();
    const made = await run('note_add', { key: ODUM.key, text: 'A & B.\n\nC.' });
    assert.equal(made.item, ODUM.key);
    assert.deepEqual(port.childNotes, [
      {
        parent: ODUM.key,
        tags: ['added-by-ai'],
        html: '<h1>Note by Claude Code</h1>\n<p>A &amp; B.</p>\n<p>C.</p>',
      },
    ]);
  });

  it('in reply to an annotation, which stays as it is', async () => {
    const { port, run } = setup();
    await run('note_add', { annotation: MARK.key, text: 'See p. 3.' });
    const [{ parent, html }] = port.childNotes;
    assert.equal(parent, ODUM.key);
    assert.match(html, /<h1>Reply by Claude Code/);
    assert.match(
      html,
      /<blockquote><p>Emergy is &lt; energy memory<\/p><p>Really\?<\/p>/
    );
    assert.match(
      html,
      /items\/PDFK2345\?annotation=MARK2345">The annotation, p\. 12</
    );
  });

  it('needs somewhere to go', async () => {
    const { run } = setup();
    for (const [args, says] of [
      [{ text: 'x' }, /Give an item/],
      [{ key: ODUM.key, text: ' ' }, /empty/],
      [{ annotation: 'NONE2345', text: 'x' }, /No annotation/],
      [{ annotation: 'LOSTMARK', text: 'x' }, /Give an item/],
      [{ key: IPCC.key, annotation: MARK.key, text: 'x' }, /isn’t in item/],
    ] as const)
      await assert.rejects(run('note_add', args), says);
  });
});

describe('organising', () => {
  it('adds tags, keeping the others', async () => {
    const { port, run } = setup();
    await run('item_tag', { keys: [ODUM.key, IPCC.key], tags: ['energy'] });
    assert.deepEqual((await port.getItem(ODUM.key))!.tags, [
      'emergy',
      'energy',
    ]);
    await assert.rejects(
      run('item_tag', { keys: [], tags: ['x'] }),
      /Give items and tags/
    );
  });

  it('files items by a collection’s name or key, making it if missing', async () => {
    const { port, run } = setup();
    const add = (collection: string, keys = [ODUM.key]) =>
      run('collection_add', { collection, keys });
    const { collection } = await add('Thesis');
    await add('Thesis', [IPCC.key]);
    await add(collection as string, [COPY.key]);
    assert.deepEqual(port.shelves, [
      {
        key: collection,
        name: 'Thesis',
        parent: null,
        items: [ODUM.key, IPCC.key, COPY.key],
      },
    ]);
    assert.deepEqual(await run('collections_list', {}), {
      collections: [{ key: collection, name: 'Thesis', parent: null }],
    });
    // One inside another: the top one is meant.
    port.shelves.push(
      { key: 'SUB12345', name: 'Thesis', parent: 'X', items: [] },
      { key: 'SUB22345', name: 'Data', parent: 'X', items: [] },
      { key: 'SUB32345', name: 'Old', parent: 'X', items: [] },
      { key: 'SUB42345', name: 'Old', parent: 'Y', items: [] }
    );
    assert.equal((await add('Thesis')).collection, collection);
    assert.equal((await add('Data')).collection, 'SUB22345');
    await assert.rejects(add('Old'), /SUB32345, SUB42345/);
    await assert.rejects(add('Thesis', []), /Give the items/);
  });
});

describe('adding items', () => {
  it('an agent gives an identifier; what it adds is marked', async () => {
    const { port, run } = setup();
    const add = (identifier: string, collection?: string) =>
      run('item_add', { identifier, tags: ['new'], collection });
    const made = await add('https://doi.org/10.1234/ABC', 'Found');
    assert.equal(made.existed, false);
    const { key } = made.item as { key: string };
    assert.deepEqual((await port.getItem(key))!.tags, ['new', 'added-by-ai']);
    assert.deepEqual(port.shelves[0].items, [key]);
    // `port` holds the whole link as its DOI, so ask for that.
    await port.setFields(key, { DOI: '10.1234/ABC' });
    const again = await add('doi:10.1234/abc');
    assert.equal(again.existed, true);
    assert.equal((again.item as { key: string }).key, key);
    await assert.rejects(add('nothing', 'Empty'), /found nothing/);
    assert.equal(port.shelves.length, 1);
  });

  it('the user’s own, from the app, isn’t marked', async () => {
    const { port } = setup();
    const csl = { title: 'A Work', DOI: '10.1234/new' };
    const made = await addItem(port, {
      csl,
      tags: ['radar'],
      collection: ' To read ',
    });
    assert.equal(made.existed, false);
    assert.deepEqual((await port.getItem(made.key))!.tags, ['radar']);
    assert.equal(port.shelves[0].name, 'To read');
    assert.deepEqual(await addItem(port, { csl }), {
      key: made.key,
      existed: true,
    });
    assert.throws(() => addItem(port, {}), /CSL-JSON/);
    assert.throws(() => addItem(port, { csl: { title: ' ' } }), /no title/);
  });
});
