/**
 * The paper as the claim, flow and argument checks see it (ADR 0063): its
 * parts, what each is for, and the paragraphs in it. Pure.
 */
import { paragraphs } from '../assistant/review/paragraphs.ts';
import type { Paragraph } from '../assistant/review/paragraphs.ts';
import { parse } from '../latex/parser/parser.ts';
import { documentSections } from '../latex/sections.ts';
import type { Range } from '../latex/source.ts';

export type Role = 'abstract' | 'introduction' | 'conclusion' | 'body';

export interface Part {
  title: string;
  role: Role;
  /** From its heading to the next one. */
  range: Range;
  paragraphs: Paragraph[];
}

const ABSTRACT = /\\begin\{abstract\}[^]*?\\end\{abstract\}/;
const REFERENCES = /\\begin\{thebibliography\}[^]*?\\end\{thebibliography\}/g;

/** What is typeset: the document environment's inside, or everything. */
export function bodyRange(source: string): Range {
  const begin = '\\begin{document}';
  const at = source.indexOf(begin);
  const start = at < 0 ? 0 : at + begin.length;
  const end = source.indexOf('\\end{document}', start);
  return { start, end: end < 0 ? source.length : end };
}

/** By its heading; the abstract is usually an environment instead. */
function roleOf(title: string): Role {
  const t = title.toLowerCase();
  if (/^(?:abstract|summary)\b/.test(t)) return 'abstract';
  if (/^introduction\b/.test(t)) return 'introduction';
  if (/\bconclusions?\b|\bconcluding\b/.test(t)) return 'conclusion';
  return 'body';
}

/** The parts that hold prose, in order. */
export function documentParts(source: string): Part[] {
  const { root } = parse(source);
  const references = [...source.matchAll(REFERENCES)].map((m) => ({
    start: m.index,
    end: m.index + m[0].length,
  }));
  const all = paragraphs(source).filter(
    (p) => !references.some((r) => p.start < r.end && p.end > r.start)
  );
  const found = ABSTRACT.exec(source);
  const abstract = found && {
    start: found.index,
    end: found.index + found[0].length,
  };
  const inAbstract = (p: Paragraph) =>
    !!abstract && p.start < abstract.end && p.end > abstract.start;
  const parts: Part[] = documentSections(root, source).map(
    ({ title, range }) => ({
      title,
      role: roleOf(title),
      range,
      paragraphs: all.filter(
        (p) => p.start >= range.start && p.start < range.end && !inAbstract(p)
      ),
    })
  );
  if (abstract)
    parts.unshift({
      title: 'Abstract',
      role: 'abstract',
      range: abstract,
      paragraphs: all.filter(inAbstract),
    });
  return parts.filter((p) => p.paragraphs.length);
}

/** The abstract and the conclusion: what they say must be shown elsewhere. */
export const isSummary = (p: Part): boolean =>
  p.role === 'abstract' || p.role === 'conclusion';
