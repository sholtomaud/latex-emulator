import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { findOpenCopy } from './open-copy.ts';

const signal = new AbortController().signal;
const answering = (body: unknown, status = 200) => {
  const urls: string[] = [];
  return {
    urls,
    fetch: async (url: string) => {
      urls.push(url);
      return new Response(
        typeof body === 'string' ? body : JSON.stringify(body),
        { status }
      );
    },
  };
};

describe('findOpenCopy', () => {
  test('Unpaywall, with the address it asks for', async () => {
    const { fetch, urls } = answering({
      best_oa_location: {
        url: 'https://x.org/p',
        url_for_pdf: 'https://x.org/p.pdf',
        version: 'acceptedVersion',
      },
    });
    assert.deepEqual(
      await findOpenCopy('10.1000/a(1)', { fetch, signal, email: 'a+b@c.edu' }),
      {
        state: 'found',
        url: 'https://x.org/p.pdf',
        version: 'accepted manuscript',
      }
    );
    assert.deepEqual(urls, [
      'https://api.unpaywall.org/v2/10.1000/a(1)?email=a%2Bb%40c.edu',
    ]);
  });
  test('without an address, OpenAlex, which has the same data', async () => {
    const { fetch, urls } = answering({
      best_oa_location: {
        pdf_url: null,
        landing_page_url: 'https://x.org/p',
        version: 'submittedVersion',
      },
    });
    assert.deepEqual(
      await findOpenCopy('10.1000/a', {
        fetch,
        signal,
        email: '',
        openAlexKey: 'k',
      }),
      {
        state: 'found',
        url: 'https://x.org/p',
        version: 'preprint',
      }
    );
    assert.deepEqual(urls, [
      'https://api.openalex.org/works/doi:10.1000/a?select=best_oa_location&api_key=k',
    ]);
  });
  test('none, unknown, or no answer', async () => {
    const run = (body: unknown, status?: number) =>
      findOpenCopy('10.1000/a', {
        ...answering(body, status),
        signal,
        email: '',
      });
    assert.deepEqual(await run({ best_oa_location: null }), { state: 'none' });
    assert.deepEqual(
      await run({ best_oa_location: { pdf_url: 'javascript:x' } }),
      { state: 'none' }
    );
    assert.deepEqual(await run({}, 404), { state: 'none' });
    assert.deepEqual(await run({}, 422), { state: 'failed', by: 'OpenAlex' });
    assert.deepEqual(await run('<p>'), { state: 'failed', by: 'OpenAlex' });
    assert.deepEqual(
      await findOpenCopy('10.1000/a', {
        fetch: async () => {
          throw new TypeError('x');
        },
        signal,
        email: 'a@b.c',
      }),
      { state: 'failed', by: 'Unpaywall' }
    );
  });
});
