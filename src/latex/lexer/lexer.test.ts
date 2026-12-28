import { describe, test } from 'node:test';
import assert from 'node:assert';
import { tokenize } from './lexer.ts';
import type { Token } from './lexer.ts';

/** Compact view of tokens: [type, value] pairs. */
const view = (src: string) =>
  tokenize(src).map((t: Token) => [t.type, t.value]);

describe('tokenize', () => {
  test('control words, text and groups', () => {
    assert.deepStrictEqual(view('\\emph{Hi}'), [
      ['command', 'emph'],
      ['begin-group', '{'],
      ['text', 'Hi'],
      ['end-group', '}'],
    ]);
  });

  test('control symbols are a single non-letter character', () => {
    assert.deepStrictEqual(view('\\%\\\\\\ '), [
      ['command', '%'],
      ['command', '\\'],
      ['command', ' '],
    ]);
  });

  test('control words may contain @ and stop at non-letters', () => {
    assert.deepStrictEqual(view('\\make@title2'), [
      ['command', 'make@title'],
      ['text', '2'],
    ]);
  });

  test('a single newline is a space; a blank line is a paragraph break', () => {
    assert.deepStrictEqual(view('a\nb\n\n  \nc'), [
      ['text', 'a'],
      ['space', '\n'],
      ['text', 'b'],
      ['parbreak', '\n\n  \n'],
      ['text', 'c'],
    ]);
  });

  test('comments swallow their newline and the next line’s indentation', () => {
    assert.deepStrictEqual(view('a% note\n   b'), [
      ['text', 'a'],
      ['comment', '% note\n   '],
      ['text', 'b'],
    ]);
  });

  test('a blank line after a comment is still a paragraph break', () => {
    assert.deepStrictEqual(view('a%\n\nb'), [
      ['text', 'a'],
      ['comment', '%\n'],
      ['parbreak', '\n'],
      ['text', 'b'],
    ]);
  });

  test('math shifts are single $ tokens; the parser pairs $$', () => {
    assert.deepStrictEqual(view('$x$$$y'), [
      ['math-shift', '$'],
      ['text', 'x'],
      ['math-shift', '$'],
      ['math-shift', '$'],
      ['math-shift', '$'],
      ['text', 'y'],
    ]);
  });

  test('square brackets are single-character text tokens', () => {
    assert.deepStrictEqual(view('a[b]c'), [
      ['text', 'a'],
      ['text', '['],
      ['text', 'b'],
      ['text', ']'],
      ['text', 'c'],
    ]);
  });

  test('special characters', () => {
    assert.deepStrictEqual(view('a~b&c#^_'), [
      ['text', 'a'],
      ['special', '~'],
      ['text', 'b'],
      ['special', '&'],
      ['text', 'c'],
      ['special', '#'],
      ['special', '^'],
      ['special', '_'],
    ]);
  });

  test('\\verb captures raw text between delimiters', () => {
    const [tok] = tokenize('\\verb|\\x{}|');
    assert.strictEqual(tok.type, 'verb');
    assert.strictEqual(tok.value, '\\x{}');
    assert.strictEqual(tok.star, false);
    assert.deepStrictEqual(tok.range, { start: 0, end: 11 });
  });

  test('\\verb* is starred', () => {
    const [tok] = tokenize('\\verb*+a b+');
    assert.strictEqual(tok.type, 'verb');
    assert.strictEqual(tok.value, 'a b');
    assert.strictEqual(tok.star, true);
  });

  test('unterminated \\verb runs to end of line and is flagged', () => {
    const [tok, next] = tokenize('\\verb|abc\nd');
    assert.strictEqual(tok.type, 'verb');
    assert.strictEqual(tok.value, 'abc');
    assert.strictEqual(tok.unterminated, true);
    assert.strictEqual(next.type, 'space');
  });

  test('verbatim environments are captured raw', () => {
    const toks = tokenize('\\begin{verbatim}\n$x$ \\y\n\\end{verbatim}!');
    assert.strictEqual(toks[0].type, 'verbatim');
    assert.strictEqual(toks[0].value, '$x$ \\y\n');
    assert.strictEqual(toks[0].env, 'verbatim');
    assert.deepStrictEqual(view('\\begin{verbatim}a\\end{verbatim}!').at(-1), [
      'text',
      '!',
    ]);
  });

  test('lstlisting is captured raw with its options; the rest of the \\begin line is dropped', () => {
    const [tok, next] = tokenize(
      '\\begin{lstlisting}[language=Python, caption={A [b] c}] ignored\nx = {1}  % no comment\n\\end{lstlisting}!'
    );
    assert.strictEqual(tok.type, 'verbatim');
    assert.strictEqual(tok.env, 'lstlisting');
    assert.strictEqual(tok.options, 'language=Python, caption={A [b] c}');
    assert.strictEqual(tok.value, 'x = {1}  % no comment\n');
    assert.deepStrictEqual([next.type, next.value], ['text', '!']);
    const [plain] = tokenize('\\begin{lstlisting}\na\n\\end{lstlisting}');
    assert.strictEqual(plain.options, undefined);
    assert.strictEqual(plain.value, 'a\n');
  });

  test('\\lstinline takes a delimiter or braces, and options', () => {
    const [a] = tokenize('\\lstinline|x[0] = {}|');
    assert.deepStrictEqual(
      [a.type, a.name, a.value],
      ['verb', 'lstinline', 'x[0] = {}']
    );
    const [b] = tokenize('\\lstinline[language=C]{int x;}!');
    assert.deepStrictEqual(
      [b.name, b.options, b.value],
      ['lstinline', 'language=C', 'int x;']
    );
    assert.strictEqual(b.raw, '\\lstinline[language=C]{int x;}');
    const [c] = tokenize('\\lstinline{open');
    assert.strictEqual(c.unterminated, true);
    // \\lstinlinex is another command.
    assert.strictEqual(tokenize('\\lstinlinex')[0].type, 'command');
  });

  test('unterminated verbatim runs to end of input and is flagged', () => {
    const [tok] = tokenize('\\begin{verbatim}abc');
    assert.strictEqual(tok.type, 'verbatim');
    assert.strictEqual(tok.value, 'abc');
    assert.strictEqual(tok.unterminated, true);
  });

  test('% is part of the address in \\url and \\href, not a comment', () => {
    for (const [src, text] of [
      ['\\url{https://a.org/x%20y} on.', ['https://a.org/x', '%', '20y']],
      ['\\href{a%b}{c}', ['a', '%', 'b', 'c']],
      ['\\url {a{%}b}', ['a', '%', 'b']],
    ] as const) {
      const toks = tokenize(src);
      assert.ok(toks.every((t) => t.type !== 'comment'));
      const texts = toks.filter((t) => t.type === 'text').map((t) => t.raw);
      assert.deepStrictEqual(texts.slice(0, text.length), text);
      assert.strictEqual(toks.map((t) => t.raw).join(''), src);
    }
  });

  test('elsewhere % still starts a comment', () => {
    for (const src of [
      '\\url{a} % b',
      '\\href{a}{b%}',
      '\\url{a%',
      '\\url{a%\n\nb}',
      '\\urls{a%}',
      '\\url a%b',
    ])
      assert.ok(
        tokenize(src).some((t) => t.type === 'comment'),
        src
      );
  });

  test('ranges are UTF-16 offsets that cover the input', () => {
    const src = 'é \\a{b}%c\n$d$';
    const toks = tokenize(src);
    assert.strictEqual(toks[0].range.start, 0);
    for (let i = 1; i < toks.length; i++)
      assert.strictEqual(toks[i].range.start, toks[i - 1].range.end);
    assert.strictEqual(toks.at(-1)!.range.end, src.length);
    for (const t of toks)
      assert.strictEqual(src.slice(t.range.start, t.range.end), t.raw);
  });

  test('a trailing lone backslash is a command with an empty name', () => {
    assert.deepStrictEqual(view('a\\'), [
      ['text', 'a'],
      ['command', ''],
    ]);
  });
});
