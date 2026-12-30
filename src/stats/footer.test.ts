import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { countItems, problemItems } from './footer.ts';
import type { DocumentStats } from './document-stats.ts';
import type { Diagnostic } from '../latex/diagnostics.ts';

const NONE: DocumentStats = {
  words: 0,
  chapters: 0,
  sections: 0,
  subsections: 0,
  figures: 0,
  tables: 0,
  equations: 0,
  citations: 0,
};
const texts = (items: { text: string }[]) => items.map((i) => i.text);

describe('the footer’s counts (#230)', () => {
  test('words and sections always show, the rest when there are some', () => {
    assert.deepEqual(texts(countItems(NONE, null)), ['0 words', '0 sections']);
    assert.deepEqual(
      texts(
        countItems(
          {
            words: 12345,
            chapters: 2,
            sections: 1,
            subsections: 3,
            figures: 1,
            tables: 2,
            equations: 1,
            citations: 1,
          },
          null
        )
      ),
      [
        '12,345 words',
        '2 chapters',
        '1 section',
        '1 figure',
        '2 tables',
        '1 equation',
        '1 work cited',
      ]
    );
  });

  test('with text selected, its words come before the total', () => {
    const [words] = countItems({ ...NONE, words: 1200 }, 1);
    assert.equal(words.text, '1 of 1,200 words');
    assert.match(words.title, /selected/);
  });

  test('subsections are in the sections’ tooltip', () => {
    const [, sections] = countItems(
      { ...NONE, sections: 2, subsections: 1 },
      null
    );
    assert.match(sections.title, /1 subsection\b/);
  });

  test('errors and warnings, not notes or spelling', () => {
    const d = (severity: Diagnostic['severity']): Diagnostic => ({
      range: { start: 0, end: 1 },
      severity,
      code: 'x',
      message: '',
      source: 'lint',
    });
    assert.deepEqual(
      texts(problemItems([d('error'), d('warning'), d('warning'), d('info')])),
      ['1 error', '2 warnings']
    );
    assert.deepEqual(problemItems([d('hint')]), []);
  });
});
