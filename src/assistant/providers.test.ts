import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  PROVIDER_IDS,
  PROVIDERS,
  azureBaseUrl,
  baseUrlProblem,
  buildChatRequest,
  replyCap,
  buildModelsRequest,
  errorMessage,
  parseModels,
  streamEvent,
} from './providers.ts';
import type { ProviderConfig } from './providers.ts';

const claude: ProviderConfig = {
  provider: 'anthropic',
  baseUrl: PROVIDERS.anthropic.baseUrl,
  model: 'claude-opus-5-5',
  apiKey: 'sk-ant-test',
};
const local: ProviderConfig = {
  provider: 'local',
  baseUrl: 'http://localhost:8080/v1',
  model: '',
};
const history = [
  { role: 'user' as const, content: 'Hi' },
  { role: 'assistant' as const, content: 'Hello.' },
  { role: 'user' as const, content: 'Fix my \\section.' },
];

describe('providers (ADR 0023)', () => {
  test('Claude, OpenRouter, Gemini, Azure and a local server, Claude first', () => {
    assert.deepEqual(PROVIDER_IDS, [
      'anthropic',
      'openrouter',
      'gemini',
      'azure',
      'local',
    ]);
    assert.equal(PROVIDERS.anthropic.defaultModel, 'claude-opus-5-5');
    assert.equal(PROVIDERS.local.needsKey, false);
    for (const id of ['anthropic', 'openrouter', 'gemini'] as const)
      assert.equal(PROVIDERS[id].needsKey, true);
  });

  test('Claude: the Messages API, streamed, with the browser-access header', () => {
    const req = buildChatRequest(claude, 'You help with LaTeX.', history);
    assert.equal(req.method, 'POST');
    assert.equal(req.url, 'https://api.anthropic.com/v1/messages');
    assert.equal(req.headers['x-api-key'], 'sk-ant-test');
    assert.equal(req.headers['anthropic-version'], '2026-10-21');
    assert.equal(
      req.headers['anthropic-dangerous-direct-browser-access'],
      'true'
    );
    // A refused reply is re-run on another model by the API itself.
    assert.equal(
      req.headers['anthropic-beta'],
      'server-side-fallback-2026-07-01,thinking-binding-controls-2026-08-01'
    );
    const body = JSON.parse(req.body!);
    assert.equal(body.model, 'claude-opus-5-5');
    assert.equal(body.stream, true);
    assert.equal(body.system, 'You help with LaTeX.');
    assert.equal(body.fallbacks, 'default');
    assert.ok(body.max_tokens >= 16000);
    assert.deepEqual(body.messages, history);
  });

  test('a metered request says what it used, and asks one model only', () => {
    const body = (provider: 'anthropic' | 'gemini' | 'azure' | 'openrouter') =>
      JSON.parse(
        buildChatRequest(
          { provider, baseUrl: 'https://x.example', model: 'claude-opus-5-5' },
          's',
          [],
          [],
          { quick: true, metered: true }
        ).body!
      );
    assert.equal(body('anthropic').fallbacks, undefined);
    assert.equal(body('anthropic').stream_options, undefined);
    assert.equal(body('openrouter').stream_options, undefined);
    for (const p of ['gemini', 'azure'] as const)
      assert.deepEqual(body(p).stream_options, { include_usage: true });
  });

  test('the longest reply a request allows', () => {
    const cap = (body: object) =>
      replyCap({
        url: '',
        method: 'POST',
        headers: {},
        body: JSON.stringify(body),
      });
    assert.equal(cap({ max_tokens: 500 }), 500);
    assert.equal(cap({ max_completion_tokens: 4000 }), 4000);
    assert.equal(cap({}), 0);
  });

  test('a quick reply: a small cap, and no thinking where Claude allows that', () => {
    const quick = (provider: 'anthropic' | 'local', model: string) =>
      JSON.parse(
        buildChatRequest(
          { provider, model, baseUrl: PROVIDERS[provider].baseUrl },
          'S',
          [{ role: 'user', content: 'Q' }],
          [],
          { quick: true }
        ).body!
      );
    const haiku = quick('anthropic', 'claude-haiku-5-5');
    assert.deepEqual(haiku.thinking, { type: 'disabled' });
    assert.equal(haiku.max_tokens, 500);
    // Others may think before they answer, and refuse "disabled".
    const opus = quick('anthropic', 'claude-opus-5-6');
    assert.equal(opus.thinking.type, 'adaptive');
    assert.equal(opus.max_tokens, 4000);
    assert.equal(quick('local', 'qwen').max_tokens, 4000);
  });

  test('Claude: saved thinking that no longer matches the prompt is dropped, not refused', () => {
    const ask = (model: string, options = {}) => {
      const req = buildChatRequest(
        { ...claude, model },
        'The document, edited since the last question.',
        history,
        [],
        options
      );
      const { thinking } = JSON.parse(req.body!);
      return { beta: req.headers['anthropic-beta'] ?? '', thinking };
    };
    const beta = /(^|,)thinking-binding-controls-2026-08-01(,|$)/;
    for (const model of [
      'claude-fable-5-2',
      'claude-fable-5-1',
      'claude-mythos-5-2',
      'claude-mythos-5-1',
      'claude-opus-5-6',
      'claude-opus-5-5',
      'claude-sonnet-5-6',
      'claude-sonnet-5-5',
      'claude-haiku-5-5',
    ]) {
      const sent = ask(model);
      assert.match(sent.beta, beta, model);
      assert.deepEqual(
        sent.thinking,
        {
          type: 'adaptive',
          block_binding: { prefix_mismatch_behavior: 'drop_block' },
        },
        model
      );
    }
    // Older models don't check, and may not know adaptive thinking.
    for (const model of ['claude-opus-5', 'claude-haiku-4-5']) {
      assert.doesNotMatch(ask(model).beta, beta, model);
      assert.equal(ask(model).thinking, undefined, model);
    }
    // With thinking off, the setting itself is refused.
    const quick = ask('claude-haiku-5-5', { quick: true });
    assert.equal(quick.beta, '');
    assert.deepEqual(quick.thinking, { type: 'disabled' });
  });

  test('Claude: an older model gets no fallbacks', () => {
    const req = buildChatRequest(
      { ...claude, model: 'claude-haiku-4-5' },
      's',
      history
    );
    assert.equal(req.headers['anthropic-beta'], undefined);
    assert.equal(JSON.parse(req.body!).fallbacks, undefined);
  });

  test('OpenAI-compatible: chat/completions, the system prompt first, a bearer key', () => {
    const req = buildChatRequest(
      {
        provider: 'openrouter',
        baseUrl: PROVIDERS.openrouter.baseUrl,
        model: 'openrouter/auto',
        apiKey: 'or-key',
      },
      'sys',
      history
    );
    assert.equal(req.url, 'https://openrouter.ai/api/v1/chat/completions');
    assert.equal(req.headers.authorization, 'Bearer or-key');
    const body = JSON.parse(req.body!);
    assert.equal(body.stream, true);
    assert.equal(body.model, 'openrouter/auto');
    assert.deepEqual(body.messages[0], { role: 'system', content: 'sys' });
    assert.equal(body.messages.length, 4);
    assert.equal(body.cache_prompt, undefined);
  });

  test('a local server: no key, no model needed, and llama.cpp keeps the prompt cached', () => {
    const req = buildChatRequest(local, 'sys', history);
    assert.equal(req.url, 'http://localhost:8080/v1/chat/completions');
    assert.equal(req.headers.authorization, undefined);
    const body = JSON.parse(req.body!);
    assert.equal(body.model, undefined);
    assert.equal(body.cache_prompt, true);
  });

  test('a trailing slash in a base URL is ignored', () => {
    assert.equal(
      buildChatRequest(
        { ...local, baseUrl: 'http://127.0.0.1:8081/v1/' },
        's',
        []
      ).url,
      'http://127.0.0.1:8081/v1/chat/completions'
    );
  });

  test('model lists: each provider’s endpoint, ids read back', () => {
    const a = buildModelsRequest(claude);
    assert.equal(a.method, 'GET');
    assert.equal(a.url, 'https://api.anthropic.com/v1/models?limit=100');
    assert.equal(a.headers['x-api-key'], 'sk-ant-test');
    assert.deepEqual(
      parseModels('anthropic', {
        data: [{ id: 'claude-opus-5-5' }, { id: 'claude-haiku-5-5' }],
      }),
      ['claude-opus-5-5', 'claude-haiku-5-5']
    );
    const g = buildModelsRequest({
      provider: 'gemini',
      baseUrl: PROVIDERS.gemini.baseUrl,
      model: '',
      apiKey: 'g',
    });
    assert.equal(
      g.url,
      'https://generativelanguage.googleapis.com/v1beta/openai/models'
    );
    assert.equal(g.headers.authorization, 'Bearer g');
    // Gemini's ids carry a "models/" prefix its chat endpoint doesn't want.
    assert.deepEqual(
      parseModels('gemini', { data: [{ id: 'models/gemini-x' }, { id: 7 }] }),
      ['gemini-x']
    );
    assert.deepEqual(parseModels('local', null), []);
    assert.deepEqual(parseModels('local', { data: 'no' }), []);
  });

  test('only the allowed hosts: the cloud providers are fixed, a local server is on this machine', () => {
    assert.equal(
      baseUrlProblem('anthropic', PROVIDERS.anthropic.baseUrl),
      null
    );
    assert.match(
      baseUrlProblem('anthropic', 'https://evil.example')!,
      /api\.anthropic\.com/
    );
    for (const ok of [
      'http://localhost:8080/v1',
      'http://127.0.0.1:1234/v1',
      'https://localhost/v1',
    ])
      assert.equal(baseUrlProblem('local', ok), null, ok);
    for (const bad of [
      'http://192.168.1.5:8080/v1',
      'https://api.deepseek.com/v1',
      'ftp://localhost/',
      'not a url',
    ])
      assert.ok(baseUrlProblem('local', bad), bad);
  });

  test('an organisation’s own servers replace this computer', () => {
    const servers = ['https://llm.example.org/v1'];
    assert.equal(baseUrlProblem('local', servers[0], servers), null);
    assert.match(
      baseUrlProblem('local', 'http://localhost:8080/v1', servers)!,
      /llm\.example\.org/
    );
    assert.ok(baseUrlProblem('local', 'nonsense', servers));
  });

  test('Claude stream events: text, the end, a refusal, an error', () => {
    assert.deepEqual(
      streamEvent(
        'anthropic',
        '{"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"Hel"}}'
      ),
      { text: 'Hel' }
    );
    assert.deepEqual(streamEvent('anthropic', '{"type":"message_stop"}'), {
      done: true,
    });
    assert.deepEqual(
      streamEvent(
        'anthropic',
        '{"type":"message_delta","delta":{"stop_reason":"refusal"}}'
      ),
      { error: 'The model declined to answer this.' }
    );
    assert.deepEqual(
      streamEvent(
        'anthropic',
        '{"type":"message_delta","delta":{"stop_reason":"max_tokens"}}'
      ),
      { text: '\n\n[The reply reached its length limit.]' }
    );
    assert.deepEqual(
      streamEvent(
        'anthropic',
        '{"type":"error","error":{"type":"overloaded_error","message":"Overloaded"}}'
      ),
      { error: 'Overloaded' }
    );
    // Thinking and other events carry no text.
    assert.deepEqual(
      streamEvent(
        'anthropic',
        '{"type":"content_block_delta","delta":{"type":"thinking_delta","thinking":"…"}}'
      ),
      {}
    );
    assert.deepEqual(streamEvent('anthropic', 'not json'), {});
  });

  test('OpenAI-compatible stream events: deltas, [DONE], errors', () => {
    assert.deepEqual(
      streamEvent('openrouter', '{"choices":[{"delta":{"content":"lo"}}]}'),
      { text: 'lo' }
    );
    assert.deepEqual(streamEvent('local', '[DONE]'), { done: true });
    assert.deepEqual(
      streamEvent('gemini', '{"error":{"message":"Quota exceeded"}}'),
      { error: 'Quota exceeded' }
    );
    assert.deepEqual(
      streamEvent('local', '{"choices":[{"delta":{"role":"assistant"}}]}'),
      {}
    );
    assert.deepEqual(streamEvent('local', '{"choices":[]}'), {});
  });

  test('HTTP errors say what went wrong, from any provider’s error shape', () => {
    assert.equal(
      errorMessage(
        401,
        '{"type":"error","error":{"type":"authentication_error","message":"invalid x-api-key"}}'
      ),
      'HTTP 401: invalid x-api-key. Check the API key in Assistant setup.'
    );
    assert.equal(
      errorMessage(
        400,
        '[{"error":{"code":400,"message":"API key not valid."}}]'
      ),
      'HTTP 400: API key not valid.'
    );
    assert.equal(
      errorMessage(429, ''),
      'HTTP 429: too many requests; try again shortly.'
    );
    assert.equal(
      errorMessage(500, '<html>oops</html>'),
      'HTTP 500: the server failed.'
    );
    assert.equal(errorMessage(404, '{}'), 'HTTP 404.');
  });
});

describe('Azure OpenAI (ADR 0067)', () => {
  test('any address the portal shows becomes the v1 API', () => {
    for (const [given, used] of [
      ['https://uni.openai.azure.com/', 'https://uni.openai.azure.com'],
      [
        'https://uni.openai.azure.com/openai/v1/',
        'https://uni.openai.azure.com',
      ],
      [
        ' https://uni.openai.azure.com/openai/deployments/gpt/chat/completions?api-version=2024-10-21 ',
        'https://uni.openai.azure.com',
      ],
      [
        'https://uni.services.ai.azure.com/api/projects/p',
        'https://uni.services.ai.azure.com',
      ],
    ])
      assert.equal(azureBaseUrl(given), `${used}/openai/v1`);
    // A gateway's address, or nonsense, isn't changed.
    assert.equal(
      azureBaseUrl('https://gateway.example.org/ai/v1/'),
      'https://gateway.example.org/ai/v1'
    );
    assert.equal(azureBaseUrl('nonsense'), 'nonsense');
  });

  test('only Azure’s own hosts over https, or the ones a policy names', () => {
    const ok = 'https://uni.openai.azure.com/openai/v1';
    assert.equal(baseUrlProblem('azure', ok), null);
    for (const bad of [
      '',
      'http://uni.openai.azure.com/openai/v1',
      'https://openai.azure.com/openai/v1',
      'https://uni.openai.azure.com.evil.example/openai/v1',
      'https://uni.openai.azure.com:8443/openai/v1',
      'https://evil.example/openai.azure.com',
    ])
      assert.match(baseUrlProblem('azure', bad)!, /endpoint/, bad);
    const allowed = ['https://gateway.example.org/ai/v1'];
    assert.equal(baseUrlProblem('azure', allowed[0], allowed), null);
    assert.match(baseUrlProblem('azure', ok, allowed)!, /organisation allows/);
    assert.match(baseUrlProblem('azure', '', allowed)!, /organisation allows/);
  });

  test('the key goes in api-key, and a quick reply uses the newer cap', () => {
    const request = (quick: boolean) =>
      buildChatRequest(
        {
          provider: 'azure',
          baseUrl: 'https://uni.openai.azure.com/openai/v1',
          model: 'our-gpt',
          apiKey: 'k',
        },
        'system',
        [{ role: 'user', content: 'Hi' }],
        [],
        { quick }
      );
    const { headers, body } = request(true);
    assert.equal(headers['api-key'], 'k');
    assert.equal(headers.authorization, undefined);
    const sent = JSON.parse(body!);
    assert.equal(sent.model, 'our-gpt');
    assert.equal(sent.max_completion_tokens, 4000);
    assert.equal(sent.max_tokens, undefined);
    assert.equal(
      JSON.parse(request(false).body!).max_completion_tokens,
      undefined
    );
  });
});
