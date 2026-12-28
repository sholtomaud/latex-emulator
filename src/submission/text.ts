import type { CommandNode, Node } from '../latex/ast/nodes.ts';
import { lookupCommand } from '../latex/commands/registry.ts';
import { SPACES } from '../latex/math/symbols.ts';
import { proseArg, withoutRuleRanges } from '../latex/lint/prose.ts';
import { keyText } from '../latex/ast/to-latex.ts';
import { applyAccent, typesetText } from '../render/typeset-text.ts';

/**
 * The document's text as a reader sees it, for the limits venues set in
 * words and characters (ADR 0047): commands give way to what they print,
 * and keys, labels and comments to nothing. Math keeps its source, so a
 * formula counts as roughly the words it is typed as. Pure.
 */

/** Symbols that print something a count or a letter would miss. */
const PRINTS: Record<string, string> = {
  '%': '%',
  $: '$',
  '&': '&',
  '#': '#',
  _: '_',
  '{': '{',
  '}': '}',
  LaTeX: 'LaTeX',
  TeX: 'TeX',
  ldots: '…',
  dots: '…',
  textellipsis: '…',
  textendash: '–',
  textemdash: '—',
  ackname: 'Acknowledgments',
  discintname: 'Disclosure of Interests',
  ss: 'ß',
  ae: 'æ',
  AE: 'Æ',
  oe: 'œ',
  OE: 'Œ',
  o: 'ø',
  O: 'Ø',
  aa: 'å',
  AA: 'Å',
  l: 'ł',
  L: 'Ł',
  i: 'ı',
  '-': '',
  '/': '',
  '@': '',
};

/** Commands whose text is set apart from the text around them. */
const APART = new Set([
  'section',
  'subsection',
  'subsubsection',
  'paragraph',
  'subparagraph',
  'caption',
  'footnote',
  'title',
  'author',
  'date',
]);

const BREAK = '\n\n';

export function textOf(nodes: Node[]): string {
  return raw(nodes)
    .replace(/[ \t]+/g, ' ')
    .replace(/ ?\n[\s]*/g, '\n\n')
    .trim();
}

function raw(nodes: Node[]): string {
  let out = '';
  for (const n of withoutRuleRanges(nodes))
    switch (n.kind) {
      case 'text':
        out += n.value;
        break;
      case 'space':
        out += ' ';
        break;
      case 'parbreak':
        out += BREAK;
        break;
      case 'special':
        out += ' '; // a tie, or a table's &
        break;
      case 'verb':
      case 'verbatim':
        out += n.value;
        break;
      case 'math':
        out += n.source;
        break;
      case 'group':
        out += raw(n.children);
        break;
      case 'environment':
        out += n.mathMode ? ' ' : BREAK + raw(n.children) + BREAK;
        break;
      case 'command':
        out += command(n);
    }
  return typesetText(out);
}

function command(c: CommandNode): string {
  if (Object.hasOwn(PRINTS, c.name)) return PRINTS[c.name];
  const spec = lookupCommand(c.name);
  if (spec?.kind === 'accent')
    return applyAccent(c.name, raw(c.args[0]?.children ?? []));
  if (c.name === 'url') return keyText(c.args[0]?.children ?? []);
  if (c.name === '\\' || c.name === 'newline' || SPACES[c.name] !== undefined)
    return ' ';
  if (c.name === 'item') return ` ${raw(c.args[0]?.children ?? [])} `;
  let m = 0;
  let text = '';
  for (const a of c.args) {
    // An optional argument is a short title, a label or a setting.
    if (!a.optional && proseArg(c, false, m)) text += raw(a.children);
    if (!a.optional) m++;
  }
  return APART.has(c.name) ? BREAK + text + BREAK : text;
}

const segmenter = new Intl.Segmenter('en', { granularity: 'word' });

/** Words as a word processor counts them: "well-known" is one. */
export function countWords(text: string): number {
  return text
    .split(/[\s—–]+/)
    .filter((w) => [...segmenter.segment(w)].some((s) => s.isWordLike)).length;
}

/** Characters with spaces, as a form's counter shows them. */
export const characters = (text: string): number =>
  [...text.replace(/\s+/g, ' ').trim()].length;
