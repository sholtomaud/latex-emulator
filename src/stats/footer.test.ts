import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { countItems, problemItems, wordsItem } from './footer.ts';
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
  goal: null,
  headings: [],
};
const texts = (items: { text: string }[]) => items.map((i) => i.text);

describe('the footer’s counts (#230)', () => {
  test('sections always show, the rest when there are some', () => {
    assert.deepEqual(texts(countItems(NONE)), ['0 sections']);
    assert.deepEqual(
      texts(
        countItems({
          words: 12345,
          chapters: 2,
          sections: 1,
          subsections: 3,
          figures: 1,
          tables: 2,
          equations: 1,
          citations: 1,
          goal: null,
          headings: [],
        })
      ),
      [
        '2 chapters',
        '1 section',
        '1 figure',
        '2 tables',
        '1 equation',
        '1 work cited',
      ]
    );
  });

  test('words, and those of the selected text before the total', () => {
    assert.equal(wordsItem(NONE, null).text, '0 words');
    assert.equal(wordsItem({ ...NONE, words: 1 }, null).text, '1 word');
    const goal = { words: 3000, kind: 'goal' } as const;
    for (const stats of [
      { ...NONE, words: 1200 },
      { ...NONE, words: 1200, goal },
    ])
      assert.equal(wordsItem(stats, 1).text, '1 of 1,200 words selected');
  });

  test('with a goal, how far along it is (#240)', () => {
    const at = (words: number, kind: 'goal' | 'limit') =>
      wordsItem({ ...NONE, words, goal: { words: 3000, kind } }, null);
    assert.equal(at(1200, 'goal').text, '1,200 of 3,000 words');
    assert.match(at(1200, 'goal').title, /1,800 words to go/);
    assert.match(at(2999, 'goal').title, /1 word to go/);
    assert.match(at(3000, 'goal').title, /goal is reached/i);
    assert.match(at(3000, 'limit').title, /0 words left/);
    assert.match(at(3001, 'limit').title, /1 word over/);
    // Only a limit can be overrun.
    assert.deepEqual(
      [at(3001, 'goal').over, at(3000, 'limit').over, at(3001, 'limit').over],
      [false, false, true]
    );
  });

  test('subsections are in the sections’ tooltip', () => {
    const [sections] = countItems({ ...NONE, sections: 2, subsections: 1 });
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
