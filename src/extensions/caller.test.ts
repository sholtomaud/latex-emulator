import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fakeHost } from '../commands/fake-host.ts';
import { callFor, extensionCommands } from './caller.ts';
import { readManifest } from './manifest.ts';

const make = (permissions: object) =>
  readManifest({
    id: 'words',
    name: 'Words',
    version: '1.0.0',
    api: '1.0',
    publisher: 'P',
    description: 'D',
    permissions,
  });

const names = (permissions: object) =>
  extensionCommands(make(permissions)).map((c) => c.name);

test('it may call what the author agreed to, and nothing that goes online', () => {
  assert.deepEqual(names({}), []);
  const reads = names({ document: 'read' });
  assert.ok(reads.includes('get_outline') && reads.includes('check'));
  assert.ok(!reads.includes('propose_edit') && !reads.includes('search_items'));
  const all = names({ document: 'edit', library: 'edit' });
  assert.ok(all.includes('apply_edit') && all.includes('zettel_create'));
  for (const outbound of ['verify_doi', 'add_reference', 'item_add'])
    assert.ok(!all.includes(outbound), outbound);
});

async function calling(permissions: object) {
  const host = await fakeHost('Energy flows downhill.');
  const now = { document: 'd1', on: true };
  const call = (name: string, args: unknown = {}) =>
    callFor(make(permissions), name, args, {
      host,
      openDocumentId: () => now.document,
      active: () => now.on,
    });
  return { host, now, call };
}
const EDIT = { quote: 'downhill', replacement: 'down', intent: 'Shorter' };

test('its edits carry its name, and need the permission', async () => {
  const { host, call } = await calling({ document: 'propose' });
  assert.equal((await call('propose_edit', EDIT)).ok, true);
  assert.equal(host.suggested[0].by, 'Words');
  const direct = await call('apply_edit', { ...EDIT, quote: 'Energy' });
  assert.equal(!direct.ok && direct.code, 'not-allowed');
  const online = await call('verify_doi', { doi: '10.1/x' });
  assert.equal(!online.ok && online.code, 'unknown-command');
});

test('switched off, or the document changed under it, it gets nothing', async () => {
  const { host, now, call } = await calling({ document: 'edit' });
  const late = call('apply_edit', EDIT);
  now.document = 'd2';
  const moved = await late;
  assert.equal(moved.ok, false);
  assert.equal(host.source, 'Energy flows downhill.');
  now.on = false;
  const off = await call('get_source');
  assert.equal(!off.ok && off.code, 'not-allowed');
});
