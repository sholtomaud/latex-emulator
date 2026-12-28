import { test } from 'node:test';
import assert from 'node:assert/strict';
import { RECALL_TOOL, runRecall } from './recall-tool.ts';

test('the tool gives passages with the key to cite and the page', async () => {
  assert.equal(RECALL_TOOL.name, 'recall_papers');
  const asked: unknown[] = [];
  const out = await runRecall(
    { query: ' plants ', limit: 99 },
    async (q, n) => {
      asked.push([q, n]);
      return [
        {
          key: 'light_2001',
          title: 'Light',
          authors: 'Lee',
          year: '2001',
          basis: 'text' as const,
          text: 'Plants need it.',
          page: 4,
        },
      ];
    }
  );
  assert.deepEqual(asked, [['plants', 20]]);
  assert.deepEqual(JSON.parse(out.content), {
    passages: [
      {
        key: 'light_2001',
        title: 'Light',
        authors: 'Lee',
        year: '2001',
        from: 'full text',
        page: 4,
        text: 'Plants need it.',
      },
    ],
  });
});

test('nothing asked, nothing found', async () => {
  const none = await runRecall({}, async () => []);
  assert.equal(none.isError, true);
  assert.match(
    (await runRecall({ query: 'x' }, async () => [])).content,
    /No passage/
  );
});
