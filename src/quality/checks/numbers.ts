/**
 * The model's part of the number checks (#61, ADR 0052): passages with
 * numbers the rules can't relate to each other, each with the tables it
 * refers to and what the rules found in it.
 */
import { paragraphs } from '../../assistant/review/paragraphs.ts';
import type { ModelCheck } from '../model-checks.ts';
import { passageTasks } from './suspects.ts';

const CODES: ReadonlySet<string> = new Set([
  'lint/test-statistic',
  'lint/percentage-of',
  'lint/sample-size',
  'lint/grim',
  'lint/grimmer',
  'lint/table-mismatch',
]);

/** What isn't a quantity: keys, references, options, years, footnote marks. */
const NOT_NUMBERS =
  /\\[a-zA-Z]*(?:cite|ref|label|section|includegraphics|vspace|hspace)[a-zA-Z]*\*?(?:\[[^\]]*\])*\{[^}]*\}|\b(?:19|20)\d\d\b/g;

const NUMBERS =
  /\d+(?:[.,]\d+)*|\b(?:two|three|four|five|six|seven|eight|nine|ten|twelve|twenty|thirty|forty|fifty|hundred|thousand|half|third|quarter)\b/gi;

const REFERENCE = /\\(?:auto|c|C)?ref\s*\{([^}]*)\}/g;

export const numbers: ModelCheck = {
  id: 'numbers',
  name: 'Numbers',
  about: 'Numbers that disagree with each other or with a table',
  instructions: `You check that the numbers in an academic text agree with each other. You get a passage, what a program already found in it, and the tables it refers to.

- Look for numbers that can't all be right: a number that differs from the table it is quoted from; parts that don't make their total; a change, ratio or percentage that doesn't follow from the numbers given; a direction (rose, fewer, twice) the numbers contradict; units or sample sizes that change without a reason.
- Do the arithmetic step by step before you answer, and allow for rounding. If a number could come from data you aren't shown, leave it out.
- The program's findings may be false alarms. Report one again only if you can say what is probably wrong.
- Say in the problem which numbers disagree, and show the sum. Never give a replacement: the author has the data and you don't.`,
  tasks({ source, diagnostics }) {
    const passages = paragraphs(source).filter((p) => {
      const count = (p.text.replace(NOT_NUMBERS, ' ').match(NUMBERS) ?? [])
        .length;
      return count > 1 || (count === 1 && p.text.search(REFERENCE) >= 0);
    });
    const labels = new Map(
      [...source.matchAll(/\\label\s*\{([^}]*)\}/g)].map((m) => [
        m[1].trim(),
        m.index,
      ])
    );
    return passageTasks(
      source,
      diagnostics,
      CODES,
      ({ start, end }) =>
        [...source.slice(start, end).matchAll(REFERENCE)].flatMap((m) => {
          const at = labels.get(m[1].trim());
          return at === undefined ? [] : [at];
        }),
      passages.map((p) => p.start)
    );
  },
};
