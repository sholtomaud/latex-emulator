import { test } from 'node:test';
import assert from 'node:assert/strict';
import { budgetFindings } from './budget.ts';
import { applyEdits } from '../templates/switch.ts';

const doc = (
  text: string,
  rows = 'Personnel & 90,000\\\\ Travel & 4,000\\\\ Equipment & 0\\\\ \\midrule Total & 94,000\\\\'
) =>
  `\\documentclass{article}\\begin{document}\\section{Aims}x\\section{Budget Justification}\\begin{tabular}{lr}Item & Cost\\\\ ${rows}\\end{tabular}\n\n${text}\n\n\\section{Next}Travel is fun.\\end{document}`;
const RULE = /budget justification/i;

test('a cost nothing explains is reported, and can be started', () => {
  const source = doc('\\paragraph{Personnel} One postdoc for a year.');
  const found = budgetFindings(RULE, source);
  assert.deepStrictEqual(
    found.map((f) => [f.severity, f.code]),
    [['warning', 'pack/budget']]
  );
  assert.match(found[0].message, /“Travel” costs 4,000/);
  const fixed = applyEdits(source, [found[0].fix!.edit]);
  assert.match(
    fixed,
    /for a year\.\n\n\\paragraph\{Travel\}\n\[Why it is needed, and how the cost was worked out\.\]\n\n\\section\{Next\}/
  );
  assert.deepStrictEqual(budgetFindings(RULE, fixed), []);
});

test('a word of the row’s name in the text explains it', () => {
  assert.deepStrictEqual(
    budgetFindings(
      RULE,
      doc('Two people (personnel) do the work. We travel to one meeting.')
    ),
    []
  );
});

test('years count together, and rows of zeros or totals need nothing', () => {
  const found = budgetFindings(
    RULE,
    doc(
      'None.',
      'Field work & 0 & 1,500\\\\ Other & 0 & 0\\\\ Total & 0 & 1,500\\\\'
    )
  );
  assert.deepStrictEqual(found.length, 1);
  assert.match(found[0].message, /“Field work” costs 1,500/);
});

test('no table, or no such section, says nothing or asks for one', () => {
  assert.deepStrictEqual(budgetFindings(/costs/, doc('x')), []);
  const none = budgetFindings(
    RULE,
    '\\documentclass{article}\\begin{document}\\section{Budget justification}One postdoc.\\end{document}'
  );
  assert.deepStrictEqual(
    none.map((f) => [f.severity, f.code]),
    [['info', 'pack/budget']]
  );
});
