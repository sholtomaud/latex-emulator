import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { addMatrix, matrixTables, responseDocument } from './matrix.ts';
import { complianceFindings, readMatrix } from './compliance.ts';
import { findRequirements } from './requirements.ts';
import type { Requirement } from './requirements.ts';
import { applyEdits } from '../templates/switch.ts';
import { renderDocument } from '../render/render-document.ts';
import { statedLimits } from '../submission/limits.ts';
import { outline } from '../submission/outline.ts';

const REQUIREMENTS: Requirement[] = [
  {
    id: '3.1',
    text: 'The supplier must keep 100% of records & notes.',
    kind: 'must',
    heading: '3 Technical_requirements',
  },
  {
    id: '3.3(a)',
    text: 'Describe your method (maximum 500 words).',
    kind: 'must',
    heading: '3 Technical_requirements',
    limit: '500 words',
  },
  { id: 'R1', text: 'Prices should be fixed.', kind: 'should', heading: '' },
];

describe('the matrix', () => {
  test('one row a requirement, naming the section that answers it', () => {
    const tex = matrixTables(REQUIREMENTS);
    assert.match(
      tex,
      /3\.1 & The supplier must keep 100\\% of records \\& notes\. & Must & \\ref\{req:3-1\} \\\\/
    );
    assert.match(tex, /3\.3\(a\) & .* & \\ref\{req:3-3-a\} \\\\/);
    assert.match(tex, /R1 & .* & Should & \\ref\{req:R1\} \\\\/);
  });

  test('a long one is several tables, as a table can’t break over pages', () => {
    const many = Array.from({ length: 30 }, (_, i) => ({
      ...REQUIREMENTS[0],
      id: `${i + 1}`,
    }));
    assert.strictEqual(
      matrixTables(many).split('\\begin{tabular}').length - 1,
      3
    );
  });
});

describe('a response from the requirements', () => {
  const source = responseDocument('River & Monitoring', REQUIREMENTS);

  test('renders cleanly, with a place for every answer', () => {
    assert.deepStrictEqual(renderDocument(source).diagnostics, []);
    assert.deepStrictEqual(
      readMatrix(source).map((r) => [r.id, r.kind, r.key, r.answered]),
      [
        ['3.1', 'must', 'req:3-1', true],
        ['3.3(a)', 'must', 'req:3-3-a', true],
        ['R1', 'should', 'req:R1', true],
      ]
    );
  });

  test('each answer has the buyer’s limit and words beside it', () => {
    const answer = outline(source).sections.find((s) =>
      s.title.includes('3.3(a)')
    )!;
    assert.deepStrictEqual(statedLimits(source, answer.range.end), {
      maxWords: 500,
    });
    assert.match(source, /% Describe your method \(maximum 500 words\)\./);
    assert.match(source, /\\section\{Technical\\_requirements\}/);
  });
});

describe('adding a matrix to a document', () => {
  const doc =
    '\\documentclass{article}\\begin{document}\\section{Method}\\label{req:3-1}We do.\\end{document}';
  const added = applyEdits(doc, addMatrix(doc, REQUIREMENTS));

  test('it goes at the end, and what is answered is known by its label', () => {
    assert.match(
      added,
      /^\\documentclass\{article\}\\usepackage\{booktabs\}\n/
    );
    assert.deepStrictEqual(
      readMatrix(added).map((r) => r.answered),
      [true, false, false]
    );
    const found = complianceFindings(added);
    assert.deepStrictEqual(
      found.map((f) => [f.severity, f.code]),
      [
        ['error', 'pack/unanswered'],
        ['warning', 'pack/unanswered'],
        ['info', 'pack/compliance'],
      ]
    );
    assert.match(found[0].message, /3\.3\(a\).*\\label\{req:3-3-a\}/);
    assert.match(found[2].message, /1 of 3 requirements/);
    assert.ok(
      added.slice(found[0].range!.start).startsWith('\\ref{req:3-3-a}')
    );
  });

  test('a second time replaces it: the buyer sent an addendum', () => {
    const again = applyEdits(added, addMatrix(added, REQUIREMENTS.slice(0, 1)));
    assert.strictEqual(readMatrix(again).length, 1);
    assert.strictEqual(again.split('{booktabs}').length, 2);
    assert.strictEqual(again.split('\\section{Compliance matrix}').length, 2);
    assert.match(again, /\\end\{document\}$/);
    const followed = added.replace(
      '\\end{document}',
      '\\section{Annex}Kept.\\end{document}'
    );
    assert.match(
      applyEdits(followed, addMatrix(followed, REQUIREMENTS)),
      /\n\n\\section\{Annex\}Kept/
    );
  });
});

test('an answer still in brackets is not an answer yet', () => {
  const source = responseDocument('T', REQUIREMENTS);
  const written = source.replace('[Your answer.]', 'We keep them all.');
  const found = complianceFindings(written);
  assert.deepStrictEqual(
    found.map((f) => [f.severity, f.code]),
    [
      ['warning', 'pack/unwritten'],
      ['info', 'pack/compliance'],
    ]
  );
  assert.match(found[0].message, /3\.3\(a\), R1\./);
  assert.match(found[1].message, /1 of 3/);
});

test('no matrix, or tables without references, give nothing to check', () => {
  assert.deepStrictEqual(
    complianceFindings('\\begin{document}Hi\\end{document}'),
    []
  );
  const bare =
    '\\begin{document}\\section{Compliance matrix}\\begin{tabular}{ll}No. & Text\\\\ 1 & A\\\\ \\end{tabular}\\end{document}';
  assert.deepStrictEqual(complianceFindings(bare), []);
});

test('from the tender’s text to a response, whole', () => {
  const source = responseDocument(
    'T',
    findRequirements('1.1 Bidders must be ~insured~ for $5m {each}.')
  );
  assert.deepStrictEqual(renderDocument(source).diagnostics, []);
});
