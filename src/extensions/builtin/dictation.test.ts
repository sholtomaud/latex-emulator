import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Store } from '../../core/store.ts';
import type { DictationState, Phase } from '../../dictation/controller.ts';
import { extensionEntries } from '../../palette/ui-commands.ts';
import { ExtensionsController, MemoryExtensions } from '../controller.ts';
import { DICTATION_ID, dictationExtension } from './dictation.ts';

function setUp(phase: Phase) {
  let toggled = 0;
  const x = new ExtensionsController({
    store: new MemoryExtensions(),
    shipped: [
      dictationExtension({
        store: new Store<DictationState>({
          phase,
          done: 0,
          total: 0,
          partial: '',
          problem: '',
        }),
        toggle: async () => void toggled++,
      }),
    ],
    start: () => assert.fail('It runs in the page.'),
    document: () => null,
    edit: async () => '',
  });
  return { x, toggled: () => toggled };
}

test('dictation is off until it is asked for, and stays as chosen', async () => {
  const { x } = setUp('off');
  assert.deepEqual(x.active(), []);
  await x.load();
  assert.deepEqual(x.active(), []);
  await x.enable(DICTATION_ID, true);
  assert.equal(x.active()[0].name, 'Dictation');
});

test('its command has a shortcut, and says what it did', async () => {
  const { x, toggled } = setUp('listening');
  await x.enable(DICTATION_ID, true);
  const [entry] = extensionEntries(x.active());
  assert.equal(entry.id, 'ext:dictation/toggle');
  assert.deepEqual(entry.keys, ['Mod+K D']);
  assert.equal(await x.command(DICTATION_ID, 'toggle'), 'Dictation stopped.');
  assert.equal(toggled(), 1);
});
