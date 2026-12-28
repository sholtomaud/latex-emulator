import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { analyze } from '../latex/analyze.ts';
import { newThread } from '../comments/threads.ts';
import type { Change } from '../changes/changes.ts';
import { countFindings, readiness } from './readiness.ts';

const source =
  '\\documentclass{article}\n\\begin{document}\nHello.\n\\section{One}\nIt... goes.\n\\section{Two}\n12 of 40 (25\\%) and x}\n\\section{Three}\nFine words.\n\\end{document}\n';
const { diagnostics, sections } = analyze(source);
const at = (quote: string) => ({
  start: source.indexOf(quote),
  end: source.indexOf(quote) + quote.length,
  quote,
});
const thread = (quote: string, status: 'open' | 'resolved') => ({
  ...newThread({
    id: quote,
    anchor: at(quote),
    author: 'you',
    text: 'Why?',
    at: 1,
  }),
  status,
});

describe('readiness', () => {
  test('an error stops a section; warnings, comments and changes hold it back', () => {
    const changes: Change[] = [
      {
        id: '1',
        group: 'g',
        ...at('Fine'),
        old: 'Good',
        author: 'assistant',
        at: 1,
        note: 'Clarity: x',
      },
      {
        id: '2',
        group: 'g',
        ...at('words'),
        old: 'word',
        author: 'assistant',
        at: 1,
      },
    ].map(({ quote: _q, ...c }): Change => ({ ...c, author: 'assistant' }));
    const parts = readiness({
      source,
      sections,
      diagnostics,
      threads: [thread('Hello', 'open'), thread('goes', 'resolved')],
      changes,
    });
    assert.deepEqual(
      parts.map((p) => [p.title, p.light, countFindings(p.findings)]),
      [
        ['Front matter', 'nearly', '1 comment'],
        ['One', 'ready', '1 suggestion'],
        ['Two', 'not-ready', countFindings(parts[2].findings)],
        ['Three', 'nearly', '1 change'],
      ]
    );
    assert.equal(parts[2].findings[0].kind, 'error');
    const [one] = parts[1].findings;
    assert.equal(one.evidence, '...');
    assert.equal(one.fix?.edits[0].text, '\\ldots{}');
    const [change] = parts[3].findings;
    assert.deepEqual(
      [change.message, change.evidence],
      ['Clarity: x', 'Fine words']
    );
  });

  test('nothing found is ready', () => {
    const [part] = readiness({
      source: 'Hi.',
      ...analyze('Hi.'),
      threads: [],
      changes: [],
    });
    assert.deepEqual(part, { title: 'Document', light: 'ready', findings: [] });
    assert.equal(countFindings([]), 'Nothing found');
  });

  test('a deleted text’s change says what was there; a lost comment is nowhere', () => {
    const [part] = readiness({
      source: 'Hi.',
      ...analyze('Hi.'),
      threads: [
        {
          ...thread('Hello', 'open'),
          anchor: { start: 0, end: 0, quote: 'Hello' },
        },
      ],
      changes: [
        {
          id: '1',
          group: 'g',
          start: 2,
          end: 2,
          old: ' there',
          author: 'you',
          at: 1,
        },
      ],
    });
    assert.deepEqual(
      part.findings.map((f) => [f.evidence, f.message]),
      [[' there', 'A tracked change to accept or reject.']]
    );
  });
});
