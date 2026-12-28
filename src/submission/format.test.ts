import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatFindings } from './format.ts';
import { applyEdits } from '../templates/switch.ts';
import type { FormatRule } from './pack.ts';

const RULE: FormatRule = {
  minFont: 11,
  margins: { top: 1, right: 1, bottom: 1, left: 1 },
  paper: 'letterpaper',
  maxLinesPerInch: 6,
  why: 'The funder says so.',
};
const doc = (cls: string, geometry: string, body = 'Text.') =>
  `\\documentclass[${cls}]{article}${geometry && `\\usepackage[${geometry}]{geometry}`}\\begin{document}${body}\\end{document}`;
const check = (source: string, rule: Partial<FormatRule> = {}) =>
  formatFindings({ ...RULE, ...rule }, source).map((f) => [
    f.severity,
    f.code,
    f.message,
  ]);

test('type and margins as asked pass, with a word about LaTeX’s 11pt', () => {
  assert.deepStrictEqual(check(doc('12pt', 'margin=1in')), []);
  const [only, ...rest] = check(doc('11pt', 'margin=1in'));
  assert.deepStrictEqual(only.slice(0, 2), ['info', 'pack/font']);
  assert.match(only[2], /10\.95/);
  assert.deepStrictEqual(rest, []);
});

test('small type and tight lines are errors', () => {
  const found = check(doc('10pt', 'margin=1in'));
  assert.deepStrictEqual(
    found.map((f) => f.slice(0, 2)),
    [
      ['error', 'pack/font'],
      ['error', 'pack/line-spacing'],
    ]
  );
  assert.match(found[0][2], /10pt.*at least 11pt.*funder says so/);
});

test('each narrow margin is named, with a fix when geometry isn’t loaded', () => {
  const found = check(doc('12pt', 'left=0.5in,right=1in,top=1in,bottom=2cm'));
  assert.deepStrictEqual(found.length, 1);
  assert.match(
    found[0][2],
    /left margin is 0\.50 in.*bottom margin is 0\.79 in/
  );
  const wide = formatFindings(
    { ...RULE, margins: { right: 3, bottom: 1, left: 1 } },
    doc('12pt', '')
  );
  assert.strictEqual(wide.length, 1);
  assert.deepStrictEqual(
    wide[0].fix?.edit.text,
    '\\usepackage[left=1in,right=3in,bottom=1in]{geometry}\n'
  );
  assert.strictEqual(
    wide[0].fix?.edit.start,
    doc('12pt', '').indexOf('\\begin{document}')
  );
});

test('the paper, and small type in the text but not in a table or caption', () => {
  assert.match(check(doc('12pt,a4paper', 'margin=1in'))[0][2], /US Letter/);
  assert.match(
    check(doc('12pt', 'margin=1in'), { paper: 'a4paper' })[0][2],
    /A4/
  );
  assert.deepStrictEqual(
    check(
      doc(
        '12pt',
        'margin=1in',
        '{\\footnotesize Squeezed in.}\\begin{table}\\small x\\end{table}'
      )
    ).map((f) => f.slice(0, 2)),
    [['warning', 'pack/small-type']]
  );
});

test('page numbers a funder adds itself can be left out', () => {
  const source = doc('12pt', 'margin=1in');
  const [f] = formatFindings(
    { why: '', noPageNumbers: 'They add their own.' },
    source
  );
  assert.deepStrictEqual(
    [f.severity, f.code],
    ['warning', 'pack/page-numbers']
  );
  const fixed = applyEdits(source, [f.fix!.edit]);
  assert.match(fixed, /\\pagestyle\{empty\}\n\\begin\{document\}/);
  assert.deepStrictEqual(
    formatFindings({ why: '', noPageNumbers: 'x' }, fixed),
    []
  );
});
