import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  QUICK_REQUESTS,
  SYSTEM_PROMPT,
  excerptLabel,
  parseAssistantSettings,
  systemPrompt,
  withExcerpt,
} from './context.ts';

describe('assistant context', () => {
  test('without permission the model gets only the instructions, never the document', () => {
    assert.equal(systemPrompt(null), SYSTEM_PROMPT);
    assert.match(SYSTEM_PROMPT, /LaTeX/);
    assert.match(SYSTEM_PROMPT, /pdflatex/);
  });

  test('with permission the document follows the fixed instructions, so they stay cached', () => {
    const s = systemPrompt({ name: 'Thesis', source: '\\section{A}' });
    // What the author has told it comes last, so the rest stays cached.
    assert.equal(
      systemPrompt({ name: 'Thesis', source: '\\section{A}' }, false, 'Told.'),
      `${s}\n\nTold.`
    );
    assert.equal(systemPrompt(null, false, 'Told.'), SYSTEM_PROMPT);
    assert.ok(s.startsWith(SYSTEM_PROMPT));
    assert.match(s, /<document name="Thesis">\n\\section\{A\}\n<\/document>$/);
  });

  test('a document name can’t break out of its attribute', () => {
    assert.match(
      systemPrompt({ name: 'a"b<c>', source: '' }),
      /<document name="a&quot;b&lt;c&gt;">/
    );
  });

  test('a policy decides which provider and server are used (ADR 0065)', () => {
    const saved = JSON.stringify({
      provider: 'openrouter',
      localBaseUrl: 'http://localhost:9000/v1',
    });
    const read = parseAssistantSettings(saved, {
      providers: ['gemini', 'local'],
      localServers: ['https://llm.example.org/v1'],
      azureResources: ['https://uni.openai.azure.com'],
    });
    assert.equal(
      read.azureBaseUrl,
      'https://uni.openai.azure.com/openai/v1',
      'given, so the user need not type it'
    );
    assert.equal(read.provider, 'gemini');
    assert.equal(read.localBaseUrl, 'https://llm.example.org/v1');
    const none = { providers: [], localServers: [], azureResources: [] };
    assert.equal(parseAssistantSettings(saved, none).provider, 'local');
    assert.equal(
      parseAssistantSettings(saved, none).localBaseUrl,
      'http://localhost:9000/v1'
    );
  });

  test('settings are read back with safe defaults', () => {
    assert.deepEqual(parseAssistantSettings(null), {
      provider: 'anthropic',
      models: {},
      localBaseUrl: 'http://localhost:8080/v1',
      azureBaseUrl: '',
      readDocuments: [],
      toolsOff: [],
      reviewDocuments: [],
      suggestDocuments: [],
      checkInDocuments: [],
      suggestModels: {},
    });
    assert.deepEqual(
      parseAssistantSettings(
        JSON.stringify({
          provider: 'local',
          models: { local: 'qwen', gemini: 3 },
          localBaseUrl: 'http://127.0.0.1:9000/v1',
          readDocuments: ['d1', 2],
          toolsOff: ['local', 'nonsense'],
          reviewDocuments: ['d1', null],
          suggestDocuments: ['d1', 4],
          checkInDocuments: [5, 'd2'],
          suggestModels: { local: 'small', openrouter: 1 },
        })
      ),
      {
        provider: 'local',
        models: { local: 'qwen' },
        localBaseUrl: 'http://127.0.0.1:9000/v1',
        azureBaseUrl: '',
        readDocuments: ['d1'],
        toolsOff: ['local'],
        reviewDocuments: ['d1'],
        suggestDocuments: ['d1'],
        checkInDocuments: ['d2'],
        suggestModels: { local: 'small' },
      }
    );
    // An unknown provider or a non-local server URL falls back.
    assert.deepEqual(
      parseAssistantSettings(
        '{"provider":"evil","localBaseUrl":"https://evil.example/v1","azureBaseUrl":"https://evil.example","models":[]}'
      ),
      {
        provider: 'anthropic',
        models: {},
        localBaseUrl: 'http://localhost:8080/v1',
        azureBaseUrl: '',
        readDocuments: [],
        toolsOff: [],
        reviewDocuments: [],
        suggestDocuments: [],
        checkInDocuments: [],
        suggestModels: {},
      }
    );
    assert.equal(parseAssistantSettings('nope').provider, 'anthropic');
  });

  test('a question about selected lines quotes them first, as LaTeX', () => {
    assert.equal(
      withExcerpt('Is this clear?', {
        text: 'A \\emph{b}.\nC.',
        startLine: 12,
        endLine: 13,
      }),
      'About lines 12–13 of my document:\n\n```latex\nA \\emph{b}.\nC.\n```\n\nIs this clear?'
    );
    assert.equal(
      excerptLabel({ text: 'x', startLine: 4, endLine: 4 }),
      'line 4'
    );
  });

  test('whole lines selected end with a newline, which is not quoted', () => {
    assert.equal(
      withExcerpt('Q', { text: 'A.\nB.\n', startLine: 3, endLine: 4 }),
      'About lines 3–4 of my document:\n\n```latex\nA.\nB.\n```\n\nQ'
    );
  });

  test('a selection containing a fence gets a longer one', () => {
    assert.match(
      withExcerpt('Q', { text: 'a ``` b ````', startLine: 1, endLine: 1 }),
      /^About line 1 of my document:\n\n`````latex\na ``` b ````\n`````\n\nQ$/
    );
  });
});

test('one-click requests about a selection are labelled and complete', () => {
  assert.deepEqual(
    QUICK_REQUESTS.map((q) => q.label),
    ['Improve wording', 'Shorten', 'Other words']
  );
  for (const q of QUICK_REQUESTS) assert.match(q.prompt, /selected text/);
});
