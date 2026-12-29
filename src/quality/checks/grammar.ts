/**
 * Grammar and tense (#111, ADR 0064), one paragraph at a time. Clarity
 * (ADR 0050) is about sentences that are hard to read; this is about ones
 * that are wrong.
 */
import type { ModelCheck } from '../model-checks.ts';
import { documentParts } from '../parts.ts';

export const grammar: ModelCheck = {
  id: 'grammar',
  name: 'Grammar',
  about: 'Mistakes in grammar and changes of tense',
  instructions: `You proofread one paragraph of an academic text. Report only mistakes:

- Grammar: agreement, articles, prepositions, sentences that aren't complete or run together, wrong or missing punctuation, a wrong word that a spelling checker would let through.
- Tense: a change of tense without a reason. What was done and found is usually in the past tense, what is always true and what the paper itself says in the present. Follow the tense that most of the paragraph uses.
- Keep the author's variety of English, words and style. What is correct stays, however you would have written it.
- Always give a replacement: the smallest one that puts it right.`,
  tasks: ({ source }) =>
    documentParts(source).flatMap(({ title, paragraphs }) =>
      paragraphs.map((p) => ({
        start: p.start,
        text: p.text,
        message: `<paragraph section="${title.replace(/[<>"&]/g, '')}">\n${p.text}\n</paragraph>`,
      }))
    ),
};
