/**
 * A zettel put into the document (ADR 0070): its claim and text as a
 * paragraph for the author to rewrite, citing the sources it draws on, and
 * where that paragraph goes. Pure.
 */
import { markdownToLatex } from '../convert/markdown.ts';
import { packageEdit } from '../latex/lint/rules/missing-package.ts';
import { parse } from '../latex/parser/parser.ts';
import { citeKeyRanges } from '../references/cite-check.ts';
import type { ZettelNode } from '../../zotero-plugin/src/protocol.ts';
import { blockAt, bodyRange } from './links.ts';

/** Notes are plain text or Markdown, unless they hold LaTeX already. */
const latex = (text: string) =>
  /\\[a-zA-Z]{2,}/.test(text.replace(/\$[^$]*\$/g, ''))
    ? text.trim()
    : markdownToLatex(text).trim();

export function draftParagraph(
  z: Pick<ZettelNode, 'title' | 'body' | 'sources'>,
  source: string
): string {
  const claim = latex(z.title);
  const text = [/[.!?]$/.test(claim) ? claim : `${claim}.`, latex(z.body)]
    .filter(Boolean)
    .join('\n');
  const cited = new Set(citeKeyRanges(text).map((k) => k.key));
  const keys = z.sources
    .map((s) => s.citationKey)
    .filter((k) => k && !cited.has(k));
  if (!keys.length) return text;
  const command = packageEdit(parse(source).root, 'natbib') ? 'cite' : 'citep';
  const cite = `\\${command}{${[...new Set(keys)].join(',')}}`;
  const end = /[.!?]$/.exec(text);
  return end
    ? `${text.slice(0, -1)} ${cite}${end[0]}`
    : `${text}${/\\end\{[^}]*\}$/.test(text) ? '\n' : ' '}${cite}.`;
}

export interface Insertion {
  start: number;
  end: number;
  text: string;
  /** Where the paragraph itself starts, once it is in. */
  at: number;
}

/** A paragraph of its own near an offset: after the one there, in the body. */
export function insertionAt(
  source: string,
  offset: number,
  paragraph: string
): Insertion {
  const body = bodyRange(source);
  const near = Math.min(Math.max(offset, body.start), body.end);
  // At the end of the body there may be only line breaks after the text.
  const before = source.slice(body.start, near).trimEnd().length;
  const place =
    blockAt(source, near)?.end ??
    blockAt(source, body.start + before)?.end ??
    near;
  // All the space there is, replaced by what a paragraph needs.
  let start = place;
  while (start > body.start && /\s/.test(source[start - 1])) start--;
  let end = place;
  while (end < body.end && /\s/.test(source[end])) end++;
  const lead = start === body.start ? '\n' : '\n\n';
  return {
    start,
    end,
    text: lead + paragraph + (end === body.end ? '\n' : '\n\n'),
    at: start + lead.length,
  };
}
