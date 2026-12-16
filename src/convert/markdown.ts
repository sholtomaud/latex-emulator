import { escapeText, escapeUrl } from './escape.ts';

/**
 * Markdown, as written by people and by chatbots (ChatGPT, Claude…), to
 * LaTeX that uses only what the emulator supports (ADR 0030, #88).
 * CommonMark's common core: ATX headings, paragraphs, emphasis, code,
 * links, lists, block quotes, fenced code, GFM tables. Maths is kept as
 * written ($…$, \(…\), \[…\]; $$…$$ becomes \[…\], as lint asks).
 */

const SECTIONS = ['section', 'subsection', 'subsubsection', 'paragraph'];

/** Inline maths: \(…\), or $…$ with no space inside its ends (Pandoc's rule). */
const INLINE =
  /(`+)([\s\S]*?[^`])\1(?!`)|\\\([\s\S]+?\\\)|\$(?=\S)([^$\n]*?\S)\$(?!\d)|\[([^\]\n]+)\]\(([^)\s]+)\)|\*\*(\S(?:[\s\S]*?\S)?)\*\*|__(\S(?:[\s\S]*?\S)?)__|\*([^\s*](?:[^*\n]*?[^\s*])?)\*|(?<![A-Za-z0-9\\])_([^\s_](?:[^_\n]*?[^\s_])?)_(?![A-Za-z0-9])/g;

export function inlineMarkdown(text: string): string {
  let out = '';
  let last = 0;
  for (const m of text.matchAll(INLINE)) {
    out += escapeText(text.slice(last, m.index));
    last = m.index + m[0].length;
    const [whole, , code, , linkText, url, bold1, bold2, it1, it2] = m;
    if (code !== undefined) out += `\\texttt{${escapeText(code.trim())}}`;
    else if (linkText !== undefined)
      out += /^(https?:|mailto:)/.test(url)
        ? `${inlineMarkdown(linkText)} (\\url{${escapeUrl(url)}})`
        : inlineMarkdown(linkText);
    else if (bold1 ?? bold2)
      out += `\\textbf{${inlineMarkdown(bold1 ?? bold2)}}`;
    else if (it1 ?? it2) out += `\\emph{${inlineMarkdown(it1 ?? it2)}}`;
    else out += whole; // maths, as written
  }
  return out + escapeText(text.slice(last));
}

interface ListLine {
  indent: number;
  ordered: boolean;
  text: string;
}

const LIST = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/;
const FENCE = /^\s*(```|~~~)/;
const HEADING = /^(#{1,6})\s+(.*?)\s*#*\s*$/;
const RULE = /^\s*([-*_])(\s*\1){2,}\s*$/;
const TABLE_SEP = /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/;

function renderList(items: ListLine[], pad: string): string[] {
  const env = items[0].ordered ? 'enumerate' : 'itemize';
  const base = items[0].indent;
  const out = [`${pad}\\begin{${env}}`];
  let i = 0;
  while (i < items.length) {
    const it = items[i];
    if (it.indent > base) {
      let j = i;
      while (j < items.length && items[j].indent > base) j++;
      out.push(...renderList(items.slice(i, j), `${pad}  `));
      i = j;
      continue;
    }
    out.push(`${pad}  \\item ${inlineMarkdown(it.text)}`);
    i++;
  }
  out.push(`${pad}\\end{${env}}`);
  return out;
}

const cells = (line: string) =>
  line
    .trim()
    .replace(/^\||\|$/g, '')
    .split('|')
    .map((c) => c.trim());

function renderTable(lines: string[]): string {
  const align = cells(lines[1]).map((c) =>
    c.endsWith(':') ? (c.startsWith(':') ? 'c' : 'r') : 'l'
  );
  const row = (line: string) =>
    `${cells(line)
      .slice(0, align.length)
      .map(inlineMarkdown)
      .join(' & ')} \\\\`;
  return [
    `\\begin{tabular}{${align.join('')}}`,
    '\\hline',
    row(lines[0]),
    '\\hline',
    ...lines.slice(2).map(row),
    '\\hline',
    '\\end{tabular}',
  ].join('\n');
}

export function markdownToLatex(markdown: string): string {
  const lines = markdown.replace(/\r\n?/g, '\n').split('\n');
  const levels = lines
    .filter((l) => HEADING.test(l))
    .map((l) => HEADING.exec(l)![1].length);
  const top = levels.length ? Math.min(...levels) : 1;
  const blocks: string[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) {
      i++;
      continue;
    }
    if (FENCE.test(line)) {
      const fence = FENCE.exec(line)![1];
      let j = i + 1;
      while (j < lines.length && !lines[j].trim().startsWith(fence)) j++;
      blocks.push(
        ['\\begin{verbatim}', ...lines.slice(i + 1, j), '\\end{verbatim}'].join(
          '\n'
        )
      );
      i = j + 1;
      continue;
    }
    if (line.trim() === '$$' || line.trim() === '\\[') {
      const close = line.trim() === '$$' ? '$$' : '\\]';
      let j = i + 1;
      while (j < lines.length && lines[j].trim() !== close) j++;
      blocks.push(['\\[', ...lines.slice(i + 1, j), '\\]'].join('\n'));
      i = j + 1;
      continue;
    }
    const heading = HEADING.exec(line);
    if (heading) {
      const level = Math.min(heading[1].length - top, SECTIONS.length - 1);
      blocks.push(`\\${SECTIONS[level]}{${inlineMarkdown(heading[2])}}`);
      i++;
      continue;
    }
    if (RULE.test(line)) {
      i++;
      continue;
    }
    if (LIST.test(line)) {
      const items: ListLine[] = [];
      while (i < lines.length && lines[i].trim()) {
        const m = LIST.exec(lines[i]);
        if (m)
          items.push({
            indent: m[1].replace(/\t/g, '    ').length,
            ordered: /\d/.test(m[2]),
            text: m[3],
          });
        else if (items.length) items.at(-1)!.text += ` ${lines[i].trim()}`;
        i++;
      }
      blocks.push(renderList(items, '').join('\n'));
      continue;
    }
    if (/^\s*>/.test(line)) {
      const quoted: string[] = [];
      while (i < lines.length && /^\s*>/.test(lines[i]))
        quoted.push(lines[i++].replace(/^\s*>\s?/, ''));
      blocks.push(
        `\\begin{quote}\n${markdownToLatex(quoted.join('\n'))}\n\\end{quote}`
      );
      continue;
    }
    if (line.includes('|') && TABLE_SEP.test(lines[i + 1] ?? '')) {
      let j = i + 2;
      while (j < lines.length && lines[j].includes('|')) j++;
      blocks.push(renderTable(lines.slice(i, j)));
      i = j;
      continue;
    }
    const para: string[] = [];
    while (
      i < lines.length &&
      lines[i].trim() &&
      !HEADING.test(lines[i]) &&
      !FENCE.test(lines[i]) &&
      !LIST.test(lines[i]) &&
      !/^\s*>/.test(lines[i])
    )
      para.push(lines[i++].trim());
    blocks.push(inlineMarkdown(para.join('\n')));
  }
  return blocks.join('\n\n');
}

/** LaTeX structure: such text is source to paste as it is. */
const LATEX =
  /\\(documentclass|usepackage|section|subsection|chapter|item\b|begin\{(document|itemize|enumerate|figure|table|tabular|center|abstract)\})/;

/**
 * Text that is Markdown (a heading, bold, a code fence, a link, a table or
 * a list of two or more items) and not LaTeX source.
 */
export function looksLikeMarkdown(text: string): boolean {
  if (LATEX.test(text)) return false;
  const listItems = text.split('\n').filter((l) => LIST.test(l)).length;
  return (
    /^#{1,6}\s+\S/m.test(text) ||
    /\*\*\S[^*\n]*\*\*/.test(text) ||
    /^\s*(```|~~~)/m.test(text) ||
    /\[[^\]\n]+\]\((https?:|mailto:)/.test(text) ||
    /^\s*\|.*\|\s*\n\s*\|?\s*:?-{2,}/m.test(text) ||
    listItems >= 2
  );
}
