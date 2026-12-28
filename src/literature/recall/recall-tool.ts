/**
 * The index as a tool for a model (ADR 0057), in the shape the assistant's
 * tools have. Not offered to the assistant yet: that follows the command
 * layer (#92). Pure.
 */
import type { Recalled } from './recall.ts';

export const RECALL_TOOL = {
  name: 'recall_papers',
  description:
    'Find passages in the author’s own papers (the references library: full texts where the author has them, else abstracts) that bear on a question or claim. Each comes with the key to cite and its page. Quote or paraphrase only what a passage says.',
  parameters: {
    type: 'object',
    properties: {
      query: {
        type: 'string',
        description: 'The question or claim, in a few words or a sentence.',
      },
      limit: { type: 'integer', minimum: 1, maximum: 20 },
    },
    required: ['query'],
    additionalProperties: false,
  },
};

export async function runRecall(
  args: Record<string, unknown>,
  recall: (query: string, limit: number) => Promise<Recalled[]>
): Promise<{ content: string; isError?: true }> {
  const query = typeof args.query === 'string' ? args.query.trim() : '';
  if (!query)
    return { content: 'Give a question or claim in query.', isError: true };
  const limit = Math.min(20, Math.max(1, Math.trunc(Number(args.limit)) || 8));
  const hits = await recall(query, limit);
  if (!hits.length)
    return {
      content:
        'No passage in the author’s indexed papers bears on this. They may not be indexed (References → Ask your papers).',
    };
  return {
    content: JSON.stringify({
      passages: hits.map(
        ({ key, title, authors, year, basis, page, text }) => ({
          key,
          title,
          authors,
          year,
          from: basis === 'text' ? 'full text' : 'abstract',
          ...(page === null ? {} : { page }),
          text,
        })
      ),
    }),
  };
}
