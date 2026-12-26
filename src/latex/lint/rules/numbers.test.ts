import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { testStatistic } from './test-statistic.ts';
import { percentageOf } from './percentage-of.ts';
import { sampleSize } from './sample-size.ts';
import { grim } from './grim.ts';
import { check, covered } from '../test-helpers.ts';

describe('lint/test-statistic', () => {
  test('a p-value that doesn’t follow, across math and text', () => {
    const src = 'It rose, $t(28) = 2.20$, \\textit{p} = .06, as expected.';
    const [d] = check(testStatistic, src);
    assert.equal(
      covered(src, [d])[0],
      '$t(28) = 2.20$, \\textit{p} = .06'.slice(1)
    );
    assert.match(d.message, /\.036/);
    // .036 is significant at .05, .06 is not.
    assert.equal(d.severity, 'warning');
  });

  test('a wrong p-value on the same side of .05 is only noted', () => {
    const [d] = check(testStatistic, '$t(28) = 2.20, p = .012$');
    assert.equal(d.severity, 'info');
  });

  test('F, chi-squared, r and z', () => {
    for (const src of [
      '$F(2, 57) = 1.20$, $p < .05$',
      '$\\chi^2(1, N = 90) = 0.90$, $p = .02$',
      '$r(48) = .10$, $p < .01$',
      '$z = 1.00$, $p = .01$',
      '$t(28) = 3.50$, $p > .05$',
    ])
      assert.equal(check(testStatistic, src).length, 1, src);
  });

  test('consistent results pass, rounding allowed', () => {
    for (const src of [
      '$t(28) = 2.20$, $p = .036$',
      '$t(28) = -2.2$, $p = .04$',
      '$t(28) = 2.20$, $p < .05$',
      '$F(1, 28) = 4.84$, $p = .036$',
      '$\\chi^{2}(1) = 3.84$, $p = .05$',
      '$\\chi^2(2, N = 1{,}200) = 5.99$; $p = .05$',
      '$r(48) = .30$, $p = .034$',
      '$z = 1.96$, $p = .05$',
      '$z = 5.0$, $p < .001$',
      '$t(28) = 1.00$, $p > .05$',
      // One-tailed, and the document says so.
      'A one-tailed test: $t(28) = 2.20$, $p = .018$',
      '$t(28) = 2.20$ was found. The $p = .5$ elsewhere',
      '$r(48) = 1.30$, $p = .5$',
    ])
      assert.deepEqual(check(testStatistic, src), [], src);
  });
});

describe('lint/percentage-of', () => {
  test('a percentage that isn’t its counts’', () => {
    const src =
      'We saw 12 of 40 patients (25\\%), 25.0\\% (12/40) and 1{,}200 out of the 2{,}000 (50\\%).';
    const ds = check(percentageOf, src);
    assert.deepEqual(covered(src, ds), [
      '12 of 40 patients (25\\%',
      '25.0\\% (12/40',
      '1{,}200 out of the 2{,}000 (50\\%',
    ]);
    assert.match(ds[0].message, /30%/);
  });

  test('right to its own rounding, and other brackets, pass', () => {
    for (const src of [
      '12 of 40 patients (30\\%)',
      '1 of 3 (33\\%) and 2 of 3 (66.7\\%)',
      '1 of 8 (13\\%) or 1 of 8 (12\\%)',
      '12 of 40 patients (95\\% CI 1--2)',
      '40 of 12 (5\\%)',
      '3 of 0 (5\\%)',
    ])
      assert.deepEqual(check(percentageOf, src), [], src);
  });
});

describe('lint/sample-size', () => {
  const doc = (abstract: string, body: string) =>
    `\\begin{document}\\begin{abstract}${abstract}\\end{abstract}${body}\\end{document}`;

  test('the abstract’s sample size is nowhere in the text', () => {
    const src = doc(
      'We asked 120 participants ($N = 120$).',
      'There were 118 participants ($N = 118$).'
    );
    const ds = check(sampleSize, src);
    assert.deepEqual(covered(src, ds), ['120']);
    assert.match(ds[0].message, /118/);
  });

  test('found anywhere in the text, or no sizes there yet, passes', () => {
    for (const src of [
      doc('$N = 1{,}200$', 'We asked 1,200 people. $N = 1100$ stayed.'),
      doc('$N = 120$', 'Method to be written.'),
      doc('Nothing.', '$N = 3$'),
      '$N = 3$',
    ])
      assert.deepEqual(check(sampleSize, src), [], src);
  });
});

describe('lint/grim', () => {
  const scale = 'Answers were on a 7-point scale ';

  test('a mean no whole-number scores can have', () => {
    const src = scale + '($M = 3.47$, $SD = 1.02$, $n = 25$).';
    const [d] = check(grim, src);
    assert.equal(covered(src, [d])[0], '3.47');
    assert.match(d.message, /3\.44 or 3\.48/);
  });

  test('possible means, big samples and other data pass', () => {
    for (const src of [
      scale + '($M = 3.48$, $n = 25$)',
      scale + '($M = 3.47$, $n = 250$)',
      scale + '($M = 3$, $n = 25$)',
      scale + '($M = 3.47$)',
      'Times were long ($M = 3.47$, $n = 25$)',
    ])
      assert.deepEqual(check(grim, src), [], src);
  });
});
