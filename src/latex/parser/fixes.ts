import type { DiagnosticFix } from '../diagnostics.ts';
import type { Range } from '../source.ts';

/**
 * One-click fixes for the parser's newcomer errors (#89). Pure: each takes
 * the source and the ranges the parser already knows, and returns edits.
 */

const insert = (at: number, text: string) => ({
  range: { start: at, end: at },
  text,
});
const remove = (range: Range) => ({ range, text: '' });

/** Back over spaces, tabs and \r from `at`. */
function trimBack(src: string, at: number, floor = 0): number {
  while (at > floor && /[ \t\r\n]/.test(src[at - 1])) at--;
  return at;
}

/** The end of the line holding `from`, before any comment and trailing space. */
export function lineEnd(src: string, from: number): number {
  const nl = src.indexOf('\n', from);
  let end = nl < 0 ? src.length : nl;
  for (let i = from; i < end; i++) {
    if (src[i] === '\\') i++;
    else if (src[i] === '%') {
      end = i;
      break;
    }
  }
  return trimBack(src, end, from);
}

const MEANING: Record<string, string> = {
  '&': 'it separates table columns',
  '#': 'it marks macro parameters',
};
const SCRIPT: Record<string, string> = { '^': 'superscript', _: 'subscript' };

/** \& for &, but ^ has no \^ that prints it. */
const escapeOf = (c: string) => (c === '^' ? '\\textasciicircum{}' : `\\${c}`);

/** The message for a special character outside its place. */
export function specialMessage(c: string): string {
  const esc = escapeOf(c);
  if (SCRIPT[c])
    return `“${c}” only works in maths, where it starts a ${SCRIPT[c]}. Put the formula in $…$, or write ${esc} to print it.`;
  if (MEANING[c])
    return `“${c}” is a special character in LaTeX (${MEANING[c]}). Write ${esc} to print it.`;
  return `“${c}” has a special meaning here; write ${esc} to print it.`;
}

const WORD = /[A-Za-z0-9_^{}\\']/;

export function specialFixes(src: string, range: Range): DiagnosticFix[] {
  const c = src.slice(range.start, range.end);
  const fixes: DiagnosticFix[] = [];
  if (SCRIPT[c]) {
    let start = range.start;
    let end = range.end;
    while (start > 0 && WORD.test(src[start - 1])) start--;
    while (end < src.length && /[A-Za-z0-9_^{}]/.test(src[end])) end++;
    const word = src.slice(start, end);
    const braces = [...word].reduce(
      (n, ch) => n + (ch === '{' ? 1 : ch === '}' ? -1 : 0),
      0
    );
    if (word.length > 1 && braces === 0)
      fixes.push({
        title: `Put “${word}” in maths: $${word}$`,
        edits: [{ range: { start, end }, text: `$${word}$` }],
      });
  }
  const esc = escapeOf(c);
  fixes.push({
    title: `Write ${esc} to print “${c}”`,
    edits: [{ range, text: esc }],
  });
  return fixes;
}

export const removeFix = (title: string, range: Range): DiagnosticFix => ({
  title,
  edits: [remove(range)],
});

export function unclosedGroupFixes(src: string, open: Range): DiagnosticFix[] {
  return [
    {
      title: 'Add } at the end of the line',
      edits: [insert(lineEnd(src, open.end), '}')],
    },
    removeFix('Remove this {', open),
  ];
}

/**
 * Inline maths closes at the end of its line; display maths, and inline
 * maths with nothing after it on the line, just before where the parser
 * stopped (a blank line or the end).
 */
export function unclosedMathFixes(
  src: string,
  delimiter: '$' | '$$' | '\\(' | '\\[',
  openEnd: number,
  contentEnd: number
): DiagnosticFix[] {
  const close =
    delimiter === '\\(' ? '\\)' : delimiter === '\\[' ? '\\]' : delimiter;
  const inline = delimiter === '$' || delimiter === '\\(';
  const eol = lineEnd(src, openEnd);
  if (inline && eol > openEnd)
    return [
      {
        title: `Add the closing ${close} at the end of the line`,
        edits: [insert(eol, close)],
      },
    ];
  const at = trimBack(src, contentEnd, openEnd);
  return [
    {
      title: `Add the closing ${close}`,
      edits: [insert(at, inline ? close : `\n${close}`)],
    },
  ];
}

/** \end{name} where the parser gave up: before an outer \end, or at the end. */
export function unclosedEnvironmentFix(
  src: string,
  name: string,
  at: number
): DiagnosticFix {
  const before = at === 0 || src[at - 1] === '\n' ? '' : '\n';
  const after = at < src.length ? '\n' : '';
  return {
    title: `Add \\end{${name}}`,
    edits: [insert(at, `${before}\\end{${name}}${after}`)],
  };
}

/** The range of the name inside a \begin{…} or \end{…} tag. */
export function tagNameRange(src: string, tag: Range): Range {
  return {
    start: src.indexOf('{', tag.start) + 1,
    end: tag.end - 1,
  };
}
