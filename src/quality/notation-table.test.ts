import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { analyze } from '../latex/analyze.ts';
import { replaceText } from '../changes/changes.ts';
import { definedUnit, notationTable } from './notation-table.ts';

const doc = (body: string) =>
  `\\documentclass{article}\n\\begin{document}\n\\maketitle\n${body}\n\\end{document}\n`;
const made = (src: string) => replaceText(src, [notationTable(src)!.edit]);

const SRC = doc(
  `\\section{Model}
Let $m$ be the mass of the body (kg), and the flow rate $q$ in m$^3$\\,s$^{-1}$.
\\begin{equation}
  E = m c^2 + \\beta q
\\end{equation}
where $c$ is the speed of light.`
);

describe('notationTable', () => {
  test('lists what the text defines, with units, before the first section', () => {
    const table = notationTable(SRC)!;
    assert.deepEqual(table.rows, [
      { symbol: 'm', meaning: 'mass of the body', unit: 'kg' },
      { symbol: 'q', meaning: 'flow rate', unit: 'm$^{3}$\\,s$^{-1}$' },
      { symbol: 'c', meaning: 'speed of light', unit: '' },
    ]);
    assert.deepEqual(table.missing, ['\\beta']);
    const out = made(SRC);
    assert.ok(out.indexOf('{Notation}') < out.indexOf('\\section{Model}'));
    assert.match(out, /\$m\$ & mass of the body & kg \\\\/);
    assert.match(out, /% The text never explains: \\beta\n/);
    // It adds no problem of its own, and the text still lacks β.
    const codes = (s: string) =>
      analyze(s)
        .diagnostics.map((d) => d.code)
        .sort();
    assert.deepEqual(codes(out), codes(SRC));
  });

  test('updating keeps the author’s rows and place, and adds new symbols', () => {
    const edited = made(SRC)
      .replace('mass of the body & kg', 'rest mass & g')
      .replace('light.', 'light. Here $\\beta$ denotes the loss.');
    const out = made(edited);
    assert.match(out, /\$m\$ & rest mass & g \\\\/);
    assert.match(out, /\$\\beta\$ & loss & {2}\\\\/);
    assert.doesNotMatch(out, /never explains/);
    assert.equal(out.split('\\begin{table}').length, 2);
    assert.equal(made(out), out);
  });

  test('two columns without units; at the end without sections', () => {
    const src = doc('Here $n$ denotes the number of farms.');
    const out = made(src);
    assert.match(out, /\{ll\}[^]*Symbol & Meaning \\\\[^]*\$n\$ & number/);
    assert.match(out, /% End of notation table\n\n\\end\{document\}/);
    assert.ok(made('Here $n$ denotes the total.').endsWith('table\n\n'));
  });

  test('nothing defined, nothing made', () => {
    assert.equal(notationTable(doc('We ran $x + y$.')), null);
    // A phrase with commands in it can't be cut safely.
    assert.equal(
      notationTable(doc('$n$ denotes the \\emph{total} of it.')),
      null
    );
  });
});

test('definedUnit reads a unit only when nothing else follows it', () => {
  assert.equal(definedUnit(' (kg)'), 'kg');
  assert.equal(definedUnit(', measured in kWh.'), 'kWh');
  assert.equal(definedUnit(' ($\\mathrm{m\\,s^{-1}}$)'), 'm\\,s$^{-1}$');
  assert.equal(definedUnit(' in W/m$^2$, or'), 'W/m$^{2}$');
  for (const no of [' in g cows', ' (see below)', ' of kg', ' in the text'])
    assert.equal(definedUnit(no), '', no);
});
