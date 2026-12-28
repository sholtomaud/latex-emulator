import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { embed, localServer } from './embeddings.ts';

const signal = new AbortController().signal;

describe('localServer', () => {
  test('only this computer, so no text leaves it', () => {
    assert.equal(
      localServer('http://localhost:8081/v1/'),
      'http://localhost:8081/v1'
    );
    assert.equal(localServer(' http://127.0.0.1:9 '), 'http://127.0.0.1:9');
    assert.equal(localServer('https://example.com/v1'), null);
    assert.equal(localServer('http://localhost.evil.com/'), null);
    assert.equal(localServer('nonsense'), null);
  });
});

describe('embed', () => {
  test('sends the texts in batches and returns unit vectors in order', async () => {
    const sizes: number[] = [];
    const texts = Array.from({ length: 40 }, (_, i) => `t${i}`);
    const { vectors, model } = await embed('http://localhost:1/v1', texts, {
      signal,
      fetch: async (url, init) => {
        assert.equal(url, 'http://localhost:1/v1/embeddings');
        const { input } = JSON.parse(String(init.body)) as { input: string[] };
        sizes.push(input.length);
        const data = input.map((t, index) => ({
          index,
          embedding: [3, t === 't39' ? 0 : 4],
        }));
        return new Response(
          JSON.stringify({ model: 'm1', data: data.reverse() })
        );
      },
    });
    assert.deepEqual(sizes, [32, 8]);
    assert.equal(model, 'http://localhost:1/v1 m1');
    assert.equal(vectors.length, 40);
    assert.ok(Math.abs(vectors[0][0] - 0.6) < 1e-6);
    assert.deepEqual([...vectors[39]], [1, 0]);
  });
  test('says what went wrong', async () => {
    const run = (fetch: () => Promise<Response>) =>
      embed('http://localhost:1/v1', ['a'], { signal, fetch });
    await assert.rejects(
      run(async () => {
        throw new TypeError('x');
      }),
      /couldn’t be reached at http:\/\/localhost:1\/v1.*--embedding/
    );
    await assert.rejects(
      run(async () => new Response('', { status: 501 })),
      /answered 501.*--embedding/
    );
    await assert.rejects(
      run(async () => new Response('{"data":[]}')),
      /no embeddings/
    );
    await assert.rejects(
      run(async () => new Response('<p>')),
      /no embeddings/
    );
    await assert.rejects(
      run(async () => new Response('{"data":[{"index":0,"embedding":["a"]}]}')),
      /no embeddings/
    );
  });
});
