/**
 * The AI-use report (ADR 0040), as a LaTeX document the app prints like any
 * other: which version, what was recorded, and each block with its model,
 * its text and what is left of it. Pure.
 */
import { escapeText } from '../convert/escape.ts';
import type { VersionMeta } from '../workspace/workspace.ts';
import type { AiBlock } from './provenance.ts';
import { blockLine, sourceName, summarise } from './statement.ts';

export interface ReportInput {
  name: string;
  /** The version's text, or the current one; the blocks' ranges are in it. */
  source: string;
  blocks: AiBlock[];
  version?: Omit<VersionMeta, 'id'>;
  /** When recording began, and now. */
  since: number;
  now: number;
}

const day = (at: number) =>
  new Date(at).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });

/** Source text as text, a paragraph for each of its lines. */
const quoted = (s: string) =>
  `\\begin{quote}\n${s
    .split('\n')
    .map((line) => escapeText(line.trim()))
    .filter(Boolean)
    .join('\n\n')}\n\\end{quote}`;

function evidence(b: AiBlock, i: number, source: string): string {
  const left = b.spans
    .map((s) => source.slice(s.start, s.end).trim())
    .filter(Boolean);
  const kept = left.join(' … ');
  return [
    `\\subsection*{${i + 1}. ${escapeText(sourceName(b.by))}}`,
    `${day(b.at)}. ${escapeText(blockLine(b, source))}.`,
    ...(b.replaced.trim() ? ['', 'It replaced:', quoted(b.replaced)] : []),
    ...(b.text.trim() ? ['', 'As accepted:', quoted(b.text)] : []),
    ...(kept && kept !== b.text.trim()
      ? ['', 'Of that, in this text:', quoted(kept)]
      : []),
  ].join('\n');
}

export function report(r: ReportInput): string {
  const { version: v, blocks, source } = r;
  const which = v
    ? `v${v.version}${v.label ? ` (${v.label})` : ''}`
    : 'current text';
  const { words, aiWords, percent } = summarise(source, blocks);
  const facts = blocks.length
    ? `The assistant's text was accepted ${blocks.length} ${blocks.length === 1 ? 'time' : 'times'}. Of the ${words} words of prose in this text, ${aiWords} (${escapeText(percent)}) are as a model wrote them.`
    : 'No text from the assistant was recorded in this document.';
  return [
    '\\documentclass[a4paper]{article}',
    '\\begin{document}',
    '\\title{AI-use report}',
    `\\author{${escapeText(`${r.name}, ${which}`)}}`,
    `\\date{${day(r.now)}}`,
    '\\maketitle',
    '\\section*{Summary}',
    facts,
    '',
    `Recording began on ${day(r.since)}.`,
    ...(v
      ? [
          '',
          `Version ${v.version} was saved on ${day(v.createdAt)}. The SHA-256 of its LaTeX source, to check this report against the file, is:`,
          '\\begin{quote}',
          `\\texttt{${v.sha256.slice(0, 32)}}\\\\`,
          `\\texttt{${v.sha256.slice(32)}}`,
          '\\end{quote}',
        ]
      : []),
    '\\section*{What this covers}',
    "LaTeX Emulator recorded this in the author's browser as text was accepted from its writing assistant: blocks inserted or copied from the chat, edits applied from it, and suggestions accepted while typing. Letters the author changed inside a block count as the author's.",
    '',
    "It does not cover other AI tools, passages under 40 characters copied from the chat, text the author retyped, or questions and comments that put no text in the document. The record is kept on the author's own computer and is not tamper-proof.",
    ...(blocks.length
      ? ['\\section*{Blocks}', ...blocks.map((b, i) => evidence(b, i, source))]
      : []),
    '\\end{document}',
    '',
  ].join('\n');
}
