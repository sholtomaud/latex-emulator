/**
 * A limit the author wrote down for one section (ADR 0049). Many funders and
 * every buyer set them call by call, so no pack can hold them. They are
 * comments, which LaTeX ignores, under the heading:
 *
 *     \section{Vision}
 *     % limit: 750 words
 *
 * Pure.
 */
export interface Limits {
  maxWords?: number;
  maxCharacters?: number;
  maxPages?: number;
  maxLines?: number;
}

const UNITS: Record<string, keyof Limits> = {
  word: 'maxWords',
  character: 'maxCharacters',
  page: 'maxPages',
  line: 'maxLines',
};

/** The limits in the comments right after `from`, the heading's end. */
export function statedLimits(source: string, from: number): Limits | null {
  const comments = /^(?:\s*\\label\{[^}]*\})?((?:\s*%[^\n]*(?:\n|$))*)/.exec(
    source.slice(from)
  )![1];
  const limits: Limits = {};
  for (const [, text] of comments.matchAll(/%\s*limit:\s*(.*)/gi))
    for (const [, n, unit] of text.matchAll(
      /(\d[\d,]*(?:\.\d+)?)\s*(word|character|page|line)s?\b/gi
    ))
      limits[UNITS[unit.toLowerCase()]] = Number(n.replaceAll(',', ''));
  return Object.keys(limits).length ? limits : null;
}
