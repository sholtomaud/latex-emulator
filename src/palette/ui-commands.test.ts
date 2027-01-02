import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  UI_COMMANDS,
  VIEW_COMMANDS,
  extensionEntries,
  listCommands,
  searchCommands,
  shortcuts,
} from './ui-commands.ts';
import type { PaletteState } from './ui-commands.ts';
import { SIDE_VIEWS } from '../util/side-views.ts';
import { strokesOf } from './keys.ts';

const state: PaletteState = {
  explorerOpen: false,
  sideView: 'explorer',
  assistantOpen: false,
  assistantPinned: true,
  reviewOpen: false,
  view: 'both',
  previewPinned: true,
  previewOut: false,
  tracking: false,
  selection: false,
};
const titles = (s: Partial<PaletteState> = {}) =>
  listCommands({ ...state, ...s }).map((c) => c.title);
const first = (query: string) =>
  searchCommands(listCommands(state), query)[0]?.id;

describe('the shortcuts', () => {
  test('no two commands share one, and none starts another', () => {
    const seen = new Map<string, string>();
    for (const [id, keys] of Object.entries(shortcuts()))
      for (const k of keys) {
        assert.equal(seen.get(k), undefined, `${k}: ${id}, ${seen.get(k)}`);
        seen.set(k, id);
      }
    for (const k of seen.keys())
      if (strokesOf(k).length > 1)
        assert.equal(seen.has(strokesOf(k)[0]), false, k);
  });

  test('every panel has one', () => {
    const keys = shortcuts();
    for (const id of [
      'toggle-side-bar',
      'toggle-preview',
      'toggle-assistant',
      'toggle-review',
    ])
      assert.ok(keys[id]?.length, id);
    for (const view of SIDE_VIEWS)
      assert.ok(keys[VIEW_COMMANDS[view]]?.length, view);
  });

  test('Ctrl/⌘+S saves the document; saving a version is another command', () => {
    assert.deepEqual(shortcuts()['save-document'], ['Mod+S']);
    assert.equal(first('save'), 'save-document');
    assert.equal(first('save version'), 'save-version');
  });

  test('every command has its own id', () => {
    const ids = UI_COMMANDS.map((c) => c.id);
    assert.equal(new Set(ids).size, ids.length);
  });
});

describe('what the list shows', () => {
  test('titles say what the command would do now', () => {
    assert.ok(titles().includes('Open Chat'));
    assert.ok(titles({ assistantOpen: true }).includes('Close Chat'));
    assert.ok(titles().includes('Open Review'));
    assert.ok(titles({ reviewOpen: true }).includes('Close Review'));
    assert.ok(titles().includes('Open Plan'));
    assert.equal(first('plan'), 'view-plan');
    assert.equal(first('help'), 'documentation');
    assert.equal(first('bug'), 'report-issue');
    assert.equal(first('open assistant'), 'view-assistant');
    assert.equal(first('comments and changes'), 'toggle-review');
    assert.ok(titles().includes('Close the preview'));
    assert.ok(titles({ view: 'editor' }).includes('Open the preview'));
    assert.ok(titles().includes('Open References'));
    assert.ok(
      titles({ explorerOpen: true, sideView: 'references' }).includes(
        'Close References'
      )
    );
    assert.ok(titles({ tracking: true }).includes('Stop tracking changes'));
    assert.ok(titles({ view: 'preview' }).includes('Show the editor too'));
    assert.ok(titles({ previewPinned: false }).includes('Pin the preview'));
    assert.equal(first('second screen'), 'preview-window');
    const out = titles({ previewOut: true });
    assert.ok(out.includes('Bring the preview back from its window'));
    assert.ok(out.includes('Open the preview'));
    assert.ok(!out.includes('Show only the page'));
    assert.ok(titles({ assistantPinned: false }).includes('Pin Chat'));
    assert.ok(titles({ explorerOpen: true }).includes('Close the side bar'));
  });

  test('commands on the selection only when there is one; never itself', () => {
    const t = 'Comment on the selection';
    assert.equal(titles().includes(t), false);
    assert.equal(titles({ selection: true }).includes(t), true);
    assert.equal(
      listCommands(state).some((c) => c.id === 'command-list'),
      false
    );
  });

  test('extensions’ commands join it', () => {
    assert.deepEqual(
      extensionEntries([
        { id: 'words', name: 'Words', commands: [{ id: 'n', title: 'Count' }] },
      ]),
      [
        {
          id: 'ext:words/n',
          title: 'Count',
          group: 'Words',
          words: '',
          keys: [],
        },
      ]
    );
  });
});

describe('searching', () => {
  test('finds a command by its words, in any order, and by others for it', () => {
    assert.equal(first('zotero'), 'zotero-settings');
    assert.equal(first('settings zot'), 'zotero-settings');
    assert.equal(first('references'), VIEW_COMMANDS.references);
    assert.equal(first('hide preview'), 'toggle-preview');
    assert.equal(first('download docx'), 'download-word');
    assert.equal(first('API key'), VIEW_COMMANDS.assistant);
    assert.equal(first('nothing like it'), undefined);
  });

  test('Zotero is searched from the list too (#229)', () => {
    assert.equal(first('search zotero'), 'search-zotero');
    assert.equal(first('zotero import bib'), 'search-zotero');
  });

  test('nothing typed: all, in their order', () => {
    const all = listCommands(state);
    assert.deepEqual(searchCommands(all, '  '), all);
  });

  test('the start of the title first, then of a word, then anywhere', () => {
    const c = (id: string, title: string, words = '') => ({
      id,
      title,
      words,
      group: '',
      keys: [],
    });
    const found = searchCommands(
      [
        c('d', 'Other', 'zoo'),
        c('c', 'Gazoo'),
        c('b', 'My zoo'),
        c('a', 'Zoo'),
      ],
      'zoo'
    );
    assert.deepEqual(
      found.map((x) => x.id),
      ['a', 'b', 'c', 'd']
    );
  });
});
