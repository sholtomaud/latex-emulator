import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { parse } from './parser.ts';
import type { DiagnosticFix } from '../diagnostics.ts';

/**
 * Plain-English errors with one-click fixes (#89): each of the common
 * newcomer errors offers fixes, checked by applying them to the source.
 */

function apply(src: string, fix: DiagnosticFix): string {
  const edits = [...fix.edits].sort((a, b) => b.range.start - a.range.start);
  let out = src;
  for (const e of edits)
    out = out.slice(0, e.range.start) + e.text + out.slice(e.range.end);
  return out;
}

/** The fixes of the one diagnostic with `code`, applied to `src`. */
function fixed(src: string, code: string): Record<string, string> {
  const found = parse(src).diagnostics.filter((d) => d.code === code);
  assert.equal(found.length, 1, `one ${code} in ${JSON.stringify(src)}`);
  return Object.fromEntries(
    (found[0].fixes ?? []).map((f) => [f.title, apply(src, f)])
  );
}

const message = (src: string, code: string) =>
  parse(src).diagnostics.find((d) => d.code === code)?.message;

describe('% in a web address', () => {
  test('is printed, as it is in pdflatex', () => {
    const r = parse('See \\url{https://a.org/x%20y} for more.');
    assert.deepEqual(r.diagnostics, []);
    assert.deepEqual(r.root.children.at(-1)?.kind, 'text');
  });

  test('in another command’s argument it ends the line: escape it', () => {
    const src = '\\footnote{See \\url{https://a.org/x%20y}.}';
    assert.deepEqual(fixed(src, 'syntax/percent-in-url'), {
      'Write \\% in the address (with hyperref)':
        '\\footnote{See \\url{https://a.org/x\\%20y}.}',
    });
  });

  test('an environment’s body is not an argument', () => {
    const src = '\\begin{quote}\\url{a%b}\\end{quote}';
    assert.deepEqual(parse(src).diagnostics, []);
  });
});

describe('special characters', () => {
  test('& in text: escape it', () => {
    assert.deepEqual(fixed('Smith & Jones', 'syntax/misplaced-special'), {
      'Write \\& to print “&”': 'Smith \\& Jones',
    });
  });

  test('# in text: escape it', () => {
    assert.deepEqual(fixed('item #3', 'syntax/misplaced-special'), {
      'Write \\# to print “#”': 'item \\#3',
    });
  });

  test('a subscript in text: put the word in maths first, or escape it', () => {
    assert.deepEqual(fixed('where x_1 is', 'syntax/misplaced-special'), {
      'Put “x_1” in maths: $x_1$': 'where $x_1$ is',
      'Write \\_ to print “_”': 'where x\\_1 is',
    });
  });

  test('a superscript in text', () => {
    assert.deepEqual(fixed('area m^2.', 'syntax/misplaced-special'), {
      'Put “m^2” in maths: $m^2$': 'area $m^2$.',
      'Write \\textasciicircum{} to print “^”': 'area m\\textasciicircum{}2.',
    });
  });

  test('an underscore on its own is only escaped', () => {
    assert.deepEqual(fixed('a _ b', 'syntax/misplaced-special'), {
      'Write \\_ to print “_”': 'a \\_ b',
    });
  });

  test('the message says what to do in plain words', () => {
    assert.equal(
      message('Smith & Jones', 'syntax/misplaced-special'),
      '“&” is a special character in LaTeX (it separates table columns). Write \\& to print it.'
    );
    assert.equal(
      message('x_1', 'syntax/misplaced-special'),
      '“_” only works in maths, where it starts a subscript. Put the formula in $…$, or write \\_ to print it.'
    );
  });
});

describe('braces', () => {
  test('a stray }: remove it', () => {
    assert.deepEqual(fixed('text}', 'syntax/unexpected-close-brace'), {
      'Remove this }': 'text',
    });
  });

  test('an unclosed {: close it at the end of the line, or remove it', () => {
    assert.deepEqual(fixed('\\textbf{bold  \nmore', 'syntax/unclosed-group'), {
      'Add } at the end of the line': '\\textbf{bold}  \nmore',
      'Remove this {': '\\textbfbold  \nmore',
    });
  });
});

describe('maths delimiters', () => {
  test('an unclosed $: close it at the end of the line', () => {
    assert.deepEqual(fixed('where $x + y is\nsmall', 'syntax/unclosed-math'), {
      'Add the closing $ at the end of the line': 'where $x + y is$\nsmall',
    });
  });

  test('an unclosed \\[: close it before the blank line', () => {
    assert.deepEqual(fixed('\\[\n  x = 1\n\nNext', 'syntax/unclosed-math'), {
      'Add the closing \\]': '\\[\n  x = 1\n\\]\n\nNext',
    });
  });
});

describe('environments', () => {
  test('an \\end with no \\begin: remove it', () => {
    assert.deepEqual(fixed('a\\end{itemize} b', 'syntax/unmatched-end'), {
      'Remove \\end{itemize}': 'a b',
    });
  });

  test('an unclosed environment at the end of the file', () => {
    assert.deepEqual(
      fixed('\\begin{itemize}\n\\item a', 'syntax/unclosed-environment'),
      { 'Add \\end{itemize}': '\\begin{itemize}\n\\item a\n\\end{itemize}' }
    );
  });

  test('an unclosed environment inside another: closed before the outer \\end', () => {
    assert.deepEqual(
      fixed(
        '\\begin{document}\n\\begin{center}\nx\n\\end{document}',
        'syntax/unclosed-environment'
      ),
      {
        'Add \\end{center}':
          '\\begin{document}\n\\begin{center}\nx\n\\end{center}\n\\end{document}',
      }
    );
  });

  test('a misspelt environment: both \\begin and \\end are corrected', () => {
    assert.deepEqual(
      fixed(
        '\\begin{itemise}\\item x\\end{itemise}',
        'syntax/unknown-environment'
      ),
      {
        'Change to itemize': '\\begin{itemize}\\item x\\end{itemize}',
      }
    );
    assert.match(
      message('\\begin{itemise}\\end{itemise}', 'syntax/unknown-environment')!,
      /^The itemise environment isn’t known\. Did you mean itemize\?/
    );
  });
});

describe('commands', () => {
  test('a misspelt command: the nearest known one', () => {
    assert.deepEqual(fixed('\\textbff{x}', 'syntax/unknown-command'), {
      'Change to \\textbf': '\\textbf{x}',
    });
    assert.equal(
      message('\\textbff{x}', 'syntax/unknown-command'),
      '\\textbff isn’t a command the emulator knows. Did you mean \\textbf?'
    );
  });

  test('a maths command in text: put it in maths', () => {
    assert.deepEqual(fixed('the angle \\alpha is', 'syntax/unknown-command'), {
      'Put it in maths: $\\alpha$': 'the angle $\\alpha$ is',
    });
    assert.deepEqual(fixed('half is \\frac{1}{2}.', 'syntax/unknown-command'), {
      'Put it in maths: $\\frac{1}{2}$': 'half is $\\frac{1}{2}$.',
    });
    assert.equal(
      message('\\alpha', 'syntax/unknown-command'),
      '\\alpha only works in maths. Put it in $…$.'
    );
  });

  test('an unknown command with nothing near it keeps its message', () => {
    assert.deepEqual(fixed('\\zzqqx{a}', 'syntax/unknown-command'), {});
    assert.equal(
      message('\\zzqqx{a}', 'syntax/unknown-command'),
      '\\zzqqx is not supported by the emulator; its arguments are shown as plain text.'
    );
  });
});
