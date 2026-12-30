import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { KeySequence, keyLabel, matchesStroke, strokesOf } from './keys.ts';
import type { KeyLike } from './keys.ts';

type Mods = Partial<
  Record<'metaKey' | 'ctrlKey' | 'altKey' | 'shiftKey', boolean>
>;
const key = (
  k: string,
  mods: Mods = {},
  code = `Key${k.toUpperCase()}`,
  timeStamp = 0
): KeyLike => ({
  key: k,
  code,
  metaKey: false,
  ctrlKey: false,
  altKey: false,
  shiftKey: false,
  timeStamp,
  ...mods,
});

describe('one stroke', () => {
  test('Mod is Ctrl or ⌘; other combinations do not match', () => {
    const m = (e: KeyLike) => matchesStroke('Mod+B', e);
    assert.equal(m(key('b', { ctrlKey: true })), true);
    assert.equal(m(key('B', { metaKey: true })), true);
    assert.equal(m(key('b')), false);
    assert.equal(m(key('b', { ctrlKey: true, shiftKey: true })), false);
    assert.equal(m(key('b', { ctrlKey: true, altKey: true })), false);
    assert.equal(m(key('p', { ctrlKey: true })), false);
  });

  test('with Alt the physical key counts: ⌥B types "∫" on a Mac', () => {
    const m = (e: KeyLike) => matchesStroke('Mod+Alt+B', e);
    assert.equal(m(key('b', { ctrlKey: true, altKey: true })), true);
    assert.equal(m(key('∫', { metaKey: true, altKey: true }, 'KeyB')), true);
    assert.equal(m(key('b', { ctrlKey: true })), false);
    assert.equal(m(key('b', { altKey: true })), false);
    assert.equal(
      m(key('b', { ctrlKey: true, altKey: true, shiftKey: true })),
      false
    );
    assert.equal(m(key('n', { ctrlKey: true, altKey: true })), false);
  });

  test('with Shift', () => {
    const on = { ctrlKey: true, shiftKey: true };
    const m = (e: KeyLike) => matchesStroke('Mod+Shift+E', e);
    assert.equal(m(key('E', on)), true);
    assert.equal(m(key('e', { metaKey: true, shiftKey: true })), true);
    assert.equal(m(key('e', { ...on, altKey: true })), false);
    assert.equal(m(key('e', { ctrlKey: true })), false);
    assert.equal(m(key('e', { shiftKey: true })), false);
    assert.equal(m(key('b', on)), false);
  });

  test('a key alone', () => {
    assert.equal(matchesStroke('F1', key('F1', {}, 'F1')), true);
    assert.equal(matchesStroke('F1', key('F1', { ctrlKey: true })), false);
    assert.equal(matchesStroke('R', key('r')), true);
  });
});

describe('sequences', () => {
  const keys = (mac = false) =>
    new KeySequence(
      { side: ['Mod+B'], references: ['Mod+K R'], list: ['Mod+Shift+P', 'F1'] },
      mac
    );

  test('one stroke, and any of several', () => {
    const k = keys();
    assert.deepEqual(k.press(key('b', { ctrlKey: true })), { run: 'side' });
    assert.deepEqual(k.press(key('F1', {}, 'F1')), { run: 'list' });
    assert.equal(k.press(key('x')), null);
  });

  test('two strokes; letting go of the modifier between them is no key', () => {
    const k = keys();
    assert.deepEqual(k.press(key('k', { ctrlKey: true })), { pending: true });
    assert.equal(k.press(key('Shift', { shiftKey: true }, 'ShiftLeft')), null);
    assert.deepEqual(k.press(key('r')), { run: 'references' });
    // Once.
    assert.equal(k.press(key('r')), null);
  });

  test('another key, or a long wait, ends it', () => {
    const k = keys();
    k.press(key('k', { ctrlKey: true }));
    assert.equal(k.press(key('q')), null);
    assert.equal(k.press(key('r')), null);
    k.press(key('k', { ctrlKey: true }, 'KeyK', 1000));
    assert.equal(k.press(key('r', {}, 'KeyR', 7000)), null);
  });

  test('the editor’s own second strokes are left to it', () => {
    const k = keys();
    k.press(key('k', { ctrlKey: true }));
    assert.equal(k.press(key('c', { ctrlKey: true })), null);
    // Another shortcut after the first stroke is that shortcut.
    k.press(key('k', { ctrlKey: true }));
    assert.deepEqual(k.press(key('b', { ctrlKey: true })), { run: 'side' });
  });

  test('on a Mac, Ctrl+K stays "delete to the end of the line"', () => {
    const k = keys(true);
    assert.equal(k.press(key('k', { ctrlKey: true })), null);
    assert.deepEqual(k.press(key('k', { metaKey: true })), { pending: true });
  });
});

describe('how a shortcut is written', () => {
  test('⌘ on a Mac, Ctrl elsewhere', () => {
    assert.equal(keyLabel('Mod+B', true), '⌘B');
    assert.equal(keyLabel('Mod+B', false), 'Ctrl+B');
    assert.equal(keyLabel('Mod+Alt+B', true), '⌥⌘B');
    assert.equal(keyLabel('Mod+Shift+P', true), '⇧⌘P');
    assert.equal(keyLabel('Mod+Shift+P', false), 'Ctrl+Shift+P');
    assert.equal(keyLabel('Mod+K R', true), '⌘K R');
    assert.equal(keyLabel('Mod+K R', false), 'Ctrl+K R');
    assert.equal(keyLabel('F1', true), 'F1');
  });

  test('its strokes', () => {
    assert.deepEqual(strokesOf('Mod+K R'), ['Mod+K', 'R']);
  });
});
