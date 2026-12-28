import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { analyze } from '../../analyze.ts';
import { parse } from '../../parser/parser.ts';
import { HunspellDictionary } from '../../spell/hunspell.ts';
import { applyFix, covered } from '../test-helpers.ts';
import { LINT_RULES, STYLE_RULES } from '../lint.ts';
import {
  NO_STYLE,
  parseProfileFile,
  profileFile,
  readProfile,
  withSwitches,
} from '../style.ts';
import type { StyleProfile } from '../style.ts';
import type { LintRule } from '../types.ts';
import { bannedPhrase } from './banned-phrase.ts';
import { emDashes } from './em-dashes.ts';
import { houseFormat } from './house-format.ts';
import { longSentence } from './long-sentence.ts';
import { requiredSection } from './required-section.ts';

const run = (rule: LintRule, source: string, style: Partial<StyleProfile>) =>
  rule.check(parse(source).root, {
    source,
    style: { ...NO_STYLE, name: 'Lab', ...style },
  });
const doc = (body: string, head = '\\documentclass{article}') =>
  `${head}\n\\begin{document}\n${body}\n\\end{document}\n`;

describe('lint/banned-phrase', () => {
  const banned = [
    { phrase: 'in order to', instead: 'to' },
    { phrase: 'very', instead: '' },
    { phrase: "don't", instead: 'do not' },
    { phrase: 'C++ (fast)', instead: '' },
  ];

  test('finds whole phrases in any case and across lines, with a fix', () => {
    const src = 'In order\nto win, don’t be very slow. Every C++ (fast) code.';
    const ds = run(bannedPhrase, src, { banned });
    assert.deepEqual(covered(src, ds), [
      'In order\nto',
      'don’t',
      'very',
      'C++ (fast)',
    ]);
    assert.ok(applyFix(src, ds[0]).startsWith('To win'));
    assert.equal(ds[0].message, 'Lab avoids “In order to”. Write “To”.');
    assert.equal(ds[2].fixes, undefined);
  });

  test('not in keys, verbatim or tables’ cells, nor blindly around commands', () => {
    const src =
      '\\label{very} \\verb|very| in \\emph{order} to \\begin{tabular}{l}very\\end{tabular}';
    const ds = run(bannedPhrase, src, { banned });
    assert.deepEqual(covered(src, ds), ['in \\emph{order} to']);
    assert.equal(ds[0].fixes, undefined);
  });
});

test('lint/long-sentence counts words to the end of a sentence', () => {
  const src = doc('One two 3.5 four five. One two three. One $x$ two three!');
  const ds = run(longSentence, src, { sentenceWords: 4 });
  assert.deepEqual(covered(src, ds), ['One two 3.5 four five.']);
  assert.equal(ds[0].message, 'This sentence has 5 words; Lab allows 4.');
});

test('lint/em-dashes is per section, and reports the first too many', () => {
  const src = doc(
    'Fine---this.\n\\section{A}\nOne---two---three—four.\n\\section{B}\nNone -- here.'
  );
  const ds = run(emDashes, src, { emDashes: 2 });
  assert.deepEqual(covered(src, ds), ['—']);
  assert.match(ds[0].message, /3 em dashes in \d+ words; Lab allows 2/);
  assert.equal(run(emDashes, src, { emDashes: 0 }).length, 2);
});

describe('lint/required-section', () => {
  test('names each missing one', () => {
    const src = doc(
      '\\begin{abstract}x\\end{abstract}\\section{2. Methods}\\subsection{Conclusions and outlook}\\bibliography{r}'
    );
    const ds = run(requiredSection, src, {
      sections: [
        'Abstract',
        'Methodology / Methods',
        'Conclusion',
        'References',
        'Bibliography',
        'Ethics/Ethical approval',
      ],
    });
    assert.deepEqual(
      ds.map((d) => d.message),
      ['Lab asks for a section called “Ethics” or “Ethical approval”.']
    );
    assert.deepEqual(covered(src, ds), ['\\begin{document}']);
  });
});

describe('lint/house-format', () => {
  const style = {
    documentClass: 'article',
    classOptions: ['12pt', 'a4paper'],
    bibliographyStyles: ['apalike'],
  };

  test('options are added in place of those they replace', () => {
    const src = doc('', '\\documentclass[10pt,draft]{article}');
    const [d, ...rest] = run(houseFormat, src, style);
    assert.deepEqual(rest, []);
    assert.ok(
      applyFix(src, d).startsWith(
        '\\documentclass[draft,12pt,a4paper]{article}'
      )
    );
  });

  test('another class or reference style', () => {
    const src = doc(
      '\\bibliographystyle{plain}',
      '\\documentclass[12pt,a4paper]{elsarticle}'
    );
    const ds = run(houseFormat, src, style);
    assert.match(ds[0].message, /uses the article class, not elsarticle/);
    assert.equal(ds[0].fixes, undefined);
    assert.match(applyFix(src, ds[1]), /\\bibliographystyle\{apalike\}/);
    const two = run(houseFormat, src, { bibliographyStyles: ['a', 'b'] });
    assert.match(two[0].message, /a or b, not plain/);
    assert.equal(two[0].fixes, undefined);
  });

  test('a document that follows it passes', () => {
    const src = doc(
      '\\bibliographystyle{apalike}',
      '\\documentclass[a4paper,12pt]{article}'
    );
    assert.deepEqual(run(houseFormat, src, style), []);
  });
});

describe('a style', () => {
  const src = doc('It is very... slow in teh end.');
  const codes = (style?: StyleProfile) =>
    analyze(src, {
      style,
      dictionary: new HunspellDictionary('', '6\nIt\nis\nvery\nslow\nin\nend'),
    }).diagnostics.map((d) => `${d.code} ${d.severity}`);

  test('without one, or without limits, the style rules say nothing', () => {
    assert.deepEqual(codes(), [
      'lint/ellipsis info',
      'spell/unknown-word info',
    ]);
    for (const r of STYLE_RULES) {
      assert.deepEqual(r.check(parse(src).root, { source: src }), []);
      assert.deepEqual(run(r, src, {}), []);
    }
  });

  test('switches rules and the spelling off, and changes how serious they are', () => {
    const profile = readProfile({
      name: 'Lab',
      rules: { 'lint/ellipsis': 'error', 'syntax/unclosed-env': 'off' },
      banned: [{ phrase: 'very' }],
    })!;
    assert.deepEqual(profile.rules, { 'lint/ellipsis': 'error' });
    assert.deepEqual(
      codes(withSwitches(profile, { 'spell/unknown-word': false })),
      ['lint/banned-phrase warning', 'lint/ellipsis error']
    );
    assert.deepEqual(
      codes(
        withSwitches(
          null,
          Object.fromEntries(LINT_RULES.map((r) => [r.meta.code, false]))
        )
      ),
      ['spell/unknown-word info']
    );
  });

  test('the author can switch on what the profile switched off', () => {
    const profile = {
      ...NO_STYLE,
      rules: { 'lint/a': 'off', 'lint/b': 'error' },
    } as StyleProfile;
    assert.deepEqual(
      withSwitches(profile, {
        'lint/a': true,
        'lint/b': true,
        'lint/c': true,
        'syntax/x': false,
      }).rules,
      { 'lint/b': 'error' }
    );
  });

  test('a profile file comes back as it was; anything else is refused', () => {
    const profile: StyleProfile = {
      ...NO_STYLE,
      name: 'Thesis',
      rules: { 'lint/grim': 'off' },
      banned: [{ phrase: 'very', instead: '' }],
      sentenceWords: 40,
      guidance: 'Plain English.',
    };
    assert.deepEqual(parseProfileFile(profileFile(profile)), profile);
    for (const no of [
      '',
      '3',
      'null',
      '{"name":"x"}',
      '{"latex-emulator-style":1}',
    ])
      assert.equal(parseProfileFile(no), null, no);
  });

  test('what isn’t right in a profile is left out, not trusted', () => {
    const p = readProfile({
      name: ` ${'x'.repeat(300)}`,
      rules: { 'lint/a': 'loud', 'lint/b': 'off' },
      banned: [null, { phrase: 3 }, { phrase: ' ok ' }],
      sentenceWords: '40',
      emDashes: -1,
      sections: ['A', '', 4],
    })!;
    assert.equal(p.name.length, 200);
    assert.deepEqual(p.rules, { 'lint/b': 'off' });
    assert.deepEqual(p.banned, [{ phrase: 'ok', instead: '' }]);
    assert.deepEqual([p.sentenceWords, p.emDashes], [null, null]);
    assert.deepEqual(p.sections, ['A']);
    assert.equal(readProfile('x'), null);
  });
});
