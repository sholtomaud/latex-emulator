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

/** The comments right after `from`, the heading's end, and where they start. */
export function underHeading(
  source: string,
  from: number
): { start: number; text: string } {
  const [all, text] = /^(?:\s*\\label\{[^}]*\})?((?:\s*%[^\n]*(?:\n|$))*)/.exec(
    source.slice(from)
  )!;
  return { start: from + all.length - text.length, text };
}

/** The limits in the comments under a heading, or a word goal (#240). */
export function statedLimits(
  source: string,
  from: number,
  kind: 'limit' | 'goal' = 'limit'
): Limits | null {
  const { text: comments } = underHeading(source, from);
  const limits: Limits = {};
  for (const [, text] of comments.matchAll(
    new RegExp(`%\\s*${kind}:\\s*(.*)`, 'gi')
  ))
    for (const [, n, unit] of text.matchAll(
      /(\d[\d,]*(?:\.\d+)?)\s*(word|character|page|line)s?\b/gi
    ))
      limits[UNITS[unit.toLowerCase()]] = Number(n.replaceAll(',', ''));
  return Object.keys(limits).length ? limits : null;
}
