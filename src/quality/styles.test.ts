import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { NO_STYLE, profileFile } from '../latex/lint/style.ts';
import {
  MemoryStyles,
  Styles,
  bannedText,
  parseBanned,
  parseLines,
  parseList,
} from './styles.ts';

const LAB = { ...NO_STYLE, name: 'Lab / 2026', sentenceWords: 30 };

async function make() {
  const repository = new MemoryStyles();
  const styles = new Styles(repository);
  await styles.openDocument('a');
  return { repository, styles, state: () => styles.store.getState() };
}

describe('Styles', () => {
  test('a document has none until one is chosen or a rule is switched', async () => {
    const { styles } = await make();
    assert.equal(styles.style(), null);
    await styles.switch('lint/grim', false);
    assert.deepEqual(styles.style(), {
      ...NO_STYLE,
      rules: { 'lint/grim': 'off' },
    });
  });

  test('an imported profile is used, kept per document, and exported again', async () => {
    const { styles, state } = await make();
    await styles.import(profileFile(LAB));
    assert.equal(
      state().status,
      'Added “Lab / 2026”. This document uses it now.'
    );
    await styles.switch('lint/grim', false);
    await styles.import(profileFile({ ...LAB, sentenceWords: 25 }));
    assert.match(state().status, /^Updated/);
    assert.equal(styles.style()?.sentenceWords, 25);
    assert.deepEqual(styles.style()?.rules, { 'lint/grim': 'off' });
    assert.deepEqual(styles.export(), {
      name: 'Lab-2026.style.json',
      contents: profileFile({ ...LAB, sentenceWords: 25 }),
    });

    await styles.openDocument('b');
    assert.equal(styles.style(), null);
    assert.equal(styles.export(), null);
    assert.deepEqual(
      state().profiles.map((p) => p.name),
      ['Lab / 2026']
    );
    await styles.choose('Lab / 2026');
    await styles.choose(null);
    assert.equal(styles.style(), null);
    await styles.openDocument('a');
    assert.equal(state().profile?.name, 'Lab / 2026');
    assert.deepEqual(state().switches, { 'lint/grim': false });
  });

  test('saving takes the document’s switches into the profile', async () => {
    const { styles, state } = await make();
    await styles.switch('lint/grim', false);
    await styles.save({ ...NO_STYLE });
    assert.equal(state().status, 'Give the style a name first.');
    await styles.save(LAB);
    assert.deepEqual(state().switches, {});
    assert.deepEqual(state().profile?.rules, { 'lint/grim': 'off' });
    await styles.save({ ...LAB, name: 'A' });
    assert.deepEqual(
      state().profiles.map((p) => p.name),
      ['A', 'Lab / 2026']
    );
  });

  test('a deleted profile is gone everywhere; a deleted document is forgotten', async () => {
    const { styles, state, repository } = await make();
    await styles.remove();
    await styles.save(LAB);
    await styles.remove();
    assert.equal(state().status, 'Deleted “Lab / 2026”.');
    assert.equal(styles.style(), null);
    assert.deepEqual(await repository.profiles(), []);
    await styles.forget('a');
    assert.equal(await repository.document('a'), undefined);
  });

  test('another file, or a document closed while loading, changes nothing', async () => {
    const { styles, state } = await make();
    await styles.import('{}');
    assert.equal(state().status, 'This isn’t a style profile.');
    await styles.switch('lint/grim', false);
    const loading = styles.openDocument('a');
    await styles.openDocument('b');
    await loading;
    assert.deepEqual(state().switches, {});
  });
});

test('profiles from extensions come and go; the document keeps its choice', async () => {
  const { styles, state, repository } = await make();
  const society = { ...LAB, name: 'Society' };
  styles.provide([society]);
  await styles.choose('Society');
  assert.equal(styles.style()?.name, 'Society');
  await styles.remove();
  assert.match(state().status, /comes from an extension/);
  styles.provide([]);
  assert.equal(state().profile, null);
  await styles.switch('lint/grim', false);
  await styles.openDocument('b');
  await styles.openDocument('a');
  assert.equal(state().profile, null);
  styles.provide([society]);
  assert.equal(state().profile?.name, 'Society');
  // One the author saved under the same name is theirs.
  await styles.save({ ...society, sentenceWords: 9 });
  assert.equal(state().profiles.filter((p) => p.name === 'Society').length, 1);
  assert.equal(state().profile?.sentenceWords, 9);
  assert.equal((await repository.profiles()).length, 1);
  await styles.remove();
  assert.equal(state().profiles.length, 1);
});

test('the form’s text and back', () => {
  const banned = [
    { phrase: 'in order to', instead: 'to' },
    { phrase: 'very', instead: '' },
  ];
  assert.equal(bannedText(banned), 'in order to => to\nvery');
  assert.deepEqual(parseBanned(` ${bannedText(banned)}\n\n`), banned);
  assert.deepEqual(parseBanned('utilise → use'), [
    { phrase: 'utilise', instead: 'use' },
  ]);
  assert.deepEqual(parseLines('a \n\n b'), ['a', 'b']);
  assert.deepEqual(parseList('12pt, a4paper,'), ['12pt', 'a4paper']);
});
