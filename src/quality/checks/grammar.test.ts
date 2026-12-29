import { test } from 'node:test';
import assert from 'node:assert/strict';
import { grammar } from './grammar.ts';

test('the grammar check reads a paragraph at a time, with its section', () => {
  const text = 'The farms grows every year, and nobody has asked them why.';
  const source = `\\begin{document}\n\\section{A <b> method}\n${text}\n\\end{document}`;
  const [task, ...more] = grammar.tasks({ source, diagnostics: [] });
  assert.equal(more.length, 0);
  assert.match(task.message, /^<paragraph section="A b method">\n/);
  assert.ok(task.message.includes(text));
  assert.ok(source.startsWith(task.text, task.start));
});
