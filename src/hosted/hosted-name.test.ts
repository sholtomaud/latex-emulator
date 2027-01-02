import { test } from 'node:test';
import assert from 'node:assert/strict';
import { HostedDatabases, PrefixedStorage, hostedName } from './hosted-name.ts';
import { MemoryStorage } from '../policy/memory-storage.ts';

test('the address, or the build, says the app is hosted, and by whom', () => {
  assert.equal(hostedName(''), null);
  assert.equal(hostedName('?ram-only'), null);
  assert.equal(hostedName('?hosted=gssk-studio-write'), 'gssk-studio-write');
  // Never the ordinary app by mistake: that one has the user's documents.
  for (const odd of ['?hosted', '?hosted=', '?hosted=a:b', '?hosted=A%20b'])
    assert.equal(hostedName(odd), 'hosted');
  assert.equal(hostedName('', true), 'hosted');
  assert.equal(hostedName('?hosted=me', true), 'me');
});

test('a hosted app sees and changes only its own preferences', () => {
  const real = new MemoryStorage();
  real.setItem('latex-emulator:side-view', 'versions');
  const own = new PrefixedStorage(real, 'studio:');
  assert.equal(own.getItem('latex-emulator:side-view'), null);
  own.setItem('latex-emulator:side-view', 'comments');
  own.setItem('b', '2');
  assert.equal(real.getItem('studio:latex-emulator:side-view'), 'comments');
  assert.equal(own.length, 2);
  assert.deepEqual(
    [own.key(0), own.key(1), own.key(2)],
    ['latex-emulator:side-view', 'b', null]
  );
  own.removeItem('b');
  assert.equal(own.getItem('b'), null);
  own.clear();
  assert.equal(own.length, 0);
  assert.equal(real.getItem('latex-emulator:side-view'), 'versions');
});

test('a hosted app keeps the author’s own things under the host’s name, and nothing of the paper', () => {
  const opened: unknown[][] = [];
  const real = {
    open: (...args: unknown[]) => (opened.push(args), 'request'),
  } as unknown as IDBFactory;
  const own = new HostedDatabases(real, 'studio:');
  const kept = ['assistant', 'shared-notes', 'styles', 'extensions', 'agents'];
  for (const name of kept)
    assert.equal(own.open(`latex-emulator-${name}`, 1), 'request');
  assert.deepEqual(
    opened,
    kept.map((name) => [`studio:latex-emulator-${name}`, 1])
  );
  for (const name of ['latex-emulator', 'latex-emulator-comments', 'keys'])
    assert.throws(() => own.open(name, 1), /isn’t kept/);
  assert.equal(opened.length, kept.length);
});
