/**
 * Sentences a reader has to read twice (ADR 0050): the first model check.
 * One paragraph at a time; the reviewing agent (ADR 0025) judges what is
 * said, this only how.
 */
import { paragraphs } from '../../assistant/review/paragraphs.ts';
import type { ModelCheck } from '../model-checks.ts';

export const clarity: ModelCheck = {
  id: 'clarity',
  name: 'Clarity',
  about: 'Sentences a reader has to read twice',
  instructions: `You check one paragraph of an academic text for sentences a careful reader has to read twice: an ambiguous “this” or “it”, a sentence that says two things at once, a noun pile, a dangling modifier, a grammatical slip that changes or hides the meaning.

- Leave correct sentences alone, however you would have written them. Matters of taste are not findings.
- Don't judge whether the claims are true or supported.
- Make the smallest change that puts it right, in the author's own words and spelling.`,
  tasks: ({ source }) =>
    paragraphs(source).map((p) => ({
      start: p.start,
      text: p.text,
      message: `<paragraph>\n${p.text}\n</paragraph>`,
    })),
};
