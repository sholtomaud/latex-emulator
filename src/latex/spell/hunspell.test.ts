import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { HunspellDictionary, parseAffix } from './hunspell.ts';

const AFF = `SET UTF-8
TRY esiarnt'
ICONV 1
ICONV ’ '
NOSUGGEST !
REP 1
REP f ph

PFX U Y 1
PFX U   0     un         .

SFX S Y 3
SFX S   y     ies        [^aeiou]y
SFX S   0     s          [aeiou]y
SFX S   0     s          [^y]

SFX D N 1
SFX D   0     ed         .
`;
const DIC = `6
try/S
play/SDU
cat/S
Paris
don't
badword/!
`;

const dict = new HunspellDictionary(AFF, DIC);

describe('parseAffix', () => {
  test('reads TRY, ICONV, REP, NOSUGGEST and the affix rules', () => {
    const a = parseAffix(AFF);
    assert.equal(a.tryChars, "esiarnt'");
    assert.deepEqual(a.iconv, [['’', "'"]]);
    assert.deepEqual(a.rep, [['f', 'ph']]);
    assert.equal(a.noSuggest, '!');
    assert.equal(a.prefixes.get('U')?.rules.length, 1);
    assert.equal(a.suffixes.get('S')?.rules.length, 3);
    assert.equal(a.suffixes.get('D')?.cross, false);
  });
});

describe('HunspellDictionary', () => {
  test('stems and the forms their affixes make', () => {
    for (const w of [
      'try',
      'tries',
      'play',
      'plays',
      'played',
      'unplay',
      'unplays',
      'cats',
    ])
      assert.ok(dict.check(w), w);
    for (const w of ['trys', 'catss', 'unplayed', 'playies', 'dog'])
      assert.ok(!dict.check(w), w);
  });

  test('case: a capitalised or all-caps word matches its lower-case entry; proper nouns keep their capital', () => {
    assert.ok(dict.check('Plays'));
    assert.ok(dict.check('PLAYS'));
    assert.ok(dict.check('Paris'));
    assert.ok(!dict.check('paris'));
  });

  test('typographic apostrophes are read as straight ones', () => {
    assert.ok(dict.check('don’t'));
  });

  test('suggestions: edits, REP replacements, never NOSUGGEST words', () => {
    assert.deepEqual(dict.suggest('ctas').slice(0, 1), ['cats']);
    assert.ok(dict.suggest('pley').includes('play'));
    assert.ok(dict.suggest('Pleys').includes('Plays'));
    assert.ok(!dict.suggest('badwor').includes('badword'));
    assert.ok(dict.check('badword'));
  });

  test('several word lists and extra words make one dictionary', () => {
    const two = new HunspellDictionary(AFF, '1\ncolour/S', '1\ncolor/S');
    assert.ok(two.check('colours') && two.check('colors'));
    two.addWords(['LaTeX', 'BibTeX']);
    assert.ok(two.check('LaTeX'));
    assert.ok(!two.check('latex'));
  });

  test('suggestions are worked out once per word', () => {
    const first = dict.suggest('ctas');
    assert.equal(dict.suggest('ctas'), first);
  });

  test('suggestions keep the word’s capitalisation and are at most five', () => {
    assert.ok(dict.suggest('Ctas').includes('Cats'));
    assert.ok(dict.suggest('a').length <= 5);
  });
});

describe('the shipped English dictionaries (en_US and en_GB together)', () => {
  const root = new URL('../../assets/dict/', import.meta.url);
  const en = new HunspellDictionary(
    readFileSync(new URL('en_US.aff', root), 'utf8'),
    readFileSync(new URL('en_US.dic', root), 'utf8'),
    readFileSync(new URL('en_GB.dic', root), 'utf8')
  );

  test('either spelling of a word is right', () => {
    for (const w of ['colour', 'color', 'emphasised', 'emphasized'])
      assert.ok(en.check(w), w);
  });

  test('knows ordinary words and their inflections', () => {
    for (const w of [
      'the',
      'mathematics',
      'equations',
      'rewritten',
      'unhappily',
      'children’s',
      'analyses',
      'Ada',
      'It',
    ])
      assert.ok(en.check(w), w);
  });

  test('flags misspellings and suggests the right word', () => {
    assert.ok(!en.check('recieve'));
    assert.ok(en.suggest('recieve').includes('receive'));
    assert.ok(!en.check('teh'));
    assert.ok(en.suggest('teh').includes('the'));
  });
});
