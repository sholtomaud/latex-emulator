import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  DECLARATION,
  blockLine,
  disclosure,
  placeStatement,
  sourceName,
  summarise,
  summaryLine,
} from './statement.ts';
import { report } from './report.ts';
import type { AiBlock } from './provenance.ts';
import { replaceText } from '../changes/changes.ts';
import { parse } from '../latex/parser/parser.ts';

const claude = { provider: 'anthropic' as const, model: 'claude-opus-5-5' };
const SOURCE =
  '\\documentclass{article}\n\\begin{document}\nOne two three four. Alpha beta gamma delta $x+y$.\n\\bibliographystyle{plain}\n\\bibliography{refs}\n\\end{document}\n';

const block = (text: string, more: Partial<AiBlock> = {}): AiBlock => {
  const start = SOURCE.indexOf(text);
  return {
    id: text,
    at: Date.UTC(2026, 11, 3, 12),
    by: claude,
    via: 'insert',
    text,
    replaced: '',
    letters: text.replace(/[^a-z]/gi, '').length,
    spans: start < 0 ? [] : [{ start, end: start + text.length }],
    ...more,
  };
};

describe('what is said about a source', () => {
  test('names and models', () => {
    assert.equal(sourceName(claude), 'Claude (Anthropic), claude-opus-5-5');
    assert.equal(
      sourceName({ provider: 'openrouter', model: 'openrouter/auto' }),
      'OpenRouter, a model it chose'
    );
    // A local model's file is named, never the folder it is in.
    assert.equal(
      sourceName({ provider: 'local', model: '/home/me/models/Qwen3-8B.gguf' }),
      'Qwen3-8B, a model run on the author’s own computer'
    );
    assert.equal(
      sourceName({ provider: 'local', model: 'C:\\models\\a.gguf' }),
      'a, a model run on the author’s own computer'
    );
    assert.equal(
      sourceName({ provider: 'local', model: '' }),
      'a model run on the author’s own computer'
    );
    assert.equal(
      sourceName({ provider: 'gemini', model: '' }),
      'Gemini (Google)'
    );
    assert.equal(sourceName(null), 'a model that was not recorded');
    // An agent from outside says only its own name (ADR 0054).
    const agent = (model: string) => ({ provider: 'agent' as const, model });
    assert.equal(sourceName(agent('Claude Code')), 'the AI agent Claude Code');
    assert.equal(sourceName(agent('')), 'an AI agent');
    assert.match(
      blockLine(
        block('One two', { by: agent('Claude Code'), via: 'edit' }),
        SOURCE
      ),
      /^An edit an agent made; 2 words, all still there$/
    );
  });
});

describe('the summary', () => {
  test('counts the words of the prose, not commands, keys or maths', () => {
    const s = summarise(SOURCE, [block('Alpha beta')]);
    assert.deepEqual([s.words, s.aiWords], [8, 2]);
    assert.equal(s.percent, '25%');
  });
  test('a word is the model’s when most of it is', () => {
    const at = SOURCE.indexOf('gamma');
    const part = (n: number) =>
      summarise(SOURCE, [
        block('gamma', { spans: [{ start: at, end: at + n }] }),
      ]).aiWords;
    assert.deepEqual([part(2), part(3)], [0, 1]);
  });
  test('small and empty shares', () => {
    const long = `${'word '.repeat(400)}ai`;
    const spans = [{ start: long.length - 2, end: long.length }];
    assert.equal(
      summarise(long, [block('ai', { spans })]).percent,
      'less than 1%'
    );
    assert.equal(summarise(long, [block('gone')]).percent, '0%');
    assert.equal(summarise('', []).percent, '0%');
  });
  test('the panel’s line', () => {
    assert.equal(
      summaryLine(SOURCE, []),
      'No text from the assistant in this document.'
    );
    assert.equal(
      summaryLine(SOURCE, [block('Alpha beta')]),
      '1 block from the assistant. About 25% of the words are still as it wrote them.'
    );
    assert.equal(
      summaryLine(SOURCE, [block('gone'), block('lost')]),
      '2 blocks from the assistant. None of that text is left.'
    );
  });
  test('one block’s line', () => {
    assert.equal(
      blockLine(block('Alpha beta'), SOURCE),
      'Inserted from the chat; 2 words, all still there'
    );
    assert.equal(
      blockLine(block('Alpha beta', { via: 'edit', letters: 18 }), SOURCE),
      'An edit applied from the chat; 2 words, 50% still there'
    );
    assert.equal(
      blockLine(block('gone', { via: 'suggestion' }), SOURCE),
      'Accepted while typing; 1 word, none left'
    );
    assert.equal(
      blockLine(block('', { via: 'edit', letters: 0, replaced: 'x' }), SOURCE),
      'An edit applied from the chat; added no words'
    );
  });
});

describe('the disclosure statement', () => {
  test('names each tool once, why, and how much is left', () => {
    const text = disclosure(SOURCE, [
      block('Alpha beta'),
      block('gamma', { via: 'edit' }),
      block('delta', {
        via: 'suggestion',
        by: { ...claude, model: 'claude-haiku-5-5' },
      }),
    ]);
    assert.equal(
      text,
      'During the preparation of this work, the author(s) used Claude (Anthropic), claude-opus-5-5; and Claude (Anthropic), claude-haiku-5-5 in order to draft passages, revise wording and suggest words while writing. About 50% of the words of the article are as these tools wrote them. After using these tools, the author(s) reviewed and edited the content as needed and take(s) full responsibility for the content of the published article.'
    );
  });
  test('one tool, with nothing left', () => {
    const text = disclosure(SOURCE, [block('gone')]);
    assert.match(
      text,
      /used Claude \(Anthropic\), claude-opus-5-5 in order to draft passages\. None of the text this tool wrote remains in the article\. After using this tool,/
    );
  });
  test('nothing recorded: nothing to declare', () => {
    assert.equal(disclosure(SOURCE, []), '');
  });
  test('it goes before the references, and replaces itself', () => {
    const once = placeStatement(SOURCE, '100% of a_b & c');
    const text = replaceText(SOURCE, [once]);
    assert.ok(
      text.includes(
        `$x+y$.\n\n\\section*{${DECLARATION}}\n100\\% of a\\_b \\& c\n\n\\bibliographystyle{plain}`
      ),
      text
    );
    const again = replaceText(text, [placeStatement(text, 'New.')]);
    assert.equal(again.split(DECLARATION).length, 2);
    assert.ok(again.includes('}\nNew.\n\n\\bibliographystyle'));
    assert.deepEqual(parse(again).diagnostics, []);
  });
  test('without a bibliography it goes at the end of the document', () => {
    const plain =
      '\\begin{document}\nText.\n% \\bibliography{x}\n\\end{document}\n';
    const text = replaceText(plain, [placeStatement(plain, 'S.')]);
    assert.ok(text.endsWith('S.\n\n\\end{document}\n'), text);
    const bare = replaceText('Text.', [placeStatement('Text.', 'S.')]);
    assert.ok(bare.endsWith(`}\nS.\n`), bare);
  });
});

describe('the report', () => {
  const version = {
    version: '1.2.0',
    createdAt: Date.UTC(2026, 11, 5, 12),
    sha256: 'a'.repeat(32) + 'b'.repeat(32),
    label: 'submitted',
  };
  const blocks = [
    block('Alpha beta'),
    block('100% \\emph{new}\n\n words', {
      via: 'edit',
      replaced: 'old_words',
      letters: 20,
      spans: [
        { start: SOURCE.indexOf('One'), end: SOURCE.indexOf('One') + 3 },
        { start: SOURCE.indexOf('gamma'), end: SOURCE.indexOf('gamma') + 5 },
      ],
    }),
  ];
  const input = {
    name: 'My_Thesis',
    source: SOURCE,
    blocks,
    since: Date.UTC(2026, 11, 1, 12),
    now: Date.UTC(2026, 11, 6, 12),
  };
  test('a version’s: identified by its hash, each block with its evidence', () => {
    const tex = report({ ...input, version });
    assert.deepEqual(parse(tex).diagnostics, []);
    for (const part of [
      'My\\_Thesis, v1.2.0 (submitted)',
      `\\texttt{${'a'.repeat(32)}}\\\\`,
      `\\texttt{${'b'.repeat(32)}}`,
      '1 December 2026',
      '100\\% \\textbackslash{}emph\\{new\\}\n\nwords',
      'old\\_words',
      'One \\ldots{} gamma',
      'claude-opus-5-5',
    ])
      assert.ok(tex.includes(part), `${part}\n${tex}`);
  });
  test('the current text, and one with nothing recorded', () => {
    const tex = report({ ...input, blocks: [] });
    assert.ok(tex.includes('My\\_Thesis, current text'));
    assert.ok(tex.includes('No text from the assistant was recorded'));
    assert.deepEqual(parse(tex).diagnostics, []);
  });
});
