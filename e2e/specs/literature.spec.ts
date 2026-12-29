import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import { editorReady } from '../support/editor.ts';
import { openView } from '../support/views.ts';

/**
 * Finding papers (ADR 0057). OpenAlex, Crossref, Semantic Scholar, doi.org
 * and the model are mocked.
 */

const cors = { 'access-control-allow-origin': '*' };
const QUESTION = 'Do plants need light to grow?';

async function mock(page: Page) {
  const asked: string[] = [];
  const model: string[] = [];
  await page.route('https://api.openalex.org/**', (route) => {
    asked.push(route.request().url());
    return route.fulfill({
      headers: cors,
      json: {
        results: [
          {
            display_name: 'Rocks, plants and light',
            doi: 'https://doi.org/10.1000/rocks',
            publication_year: 1999,
            authorships: [{ author: { display_name: 'R. Stone' } }],
          },
          {
            display_name: 'Light and growth',
            doi: 'https://doi.org/10.1000/light',
            publication_year: 2001,
            cited_by_count: 12,
            authorships: [{ author: { display_name: 'Ann Light' } }],
            primary_location: { source: { display_name: 'Journal of Light' } },
            abstract_inverted_index: { Plants: [0], need: [1], 'light.': [2] },
          },
        ],
      },
    });
  });
  await page.route('https://api.crossref.org/**', (route) => {
    asked.push(route.request().url());
    return route.fulfill({
      headers: cors,
      json: {
        message: {
          items: [
            {
              DOI: '10.1000/LIGHT',
              title: ['Light and growth'],
              author: [{ given: 'Ann', family: 'Light' }],
            },
          ],
        },
      },
    });
  });
  await page.route('https://api.semanticscholar.org/**', (route) => {
    asked.push(route.request().url());
    return route.fulfill({ status: 429, headers: cors, json: {} });
  });
  await page.route('https://doi.org/**', (route) =>
    route.fulfill({
      headers: cors,
      contentType: 'application/vnd.citationstyles.csl+json',
      body: JSON.stringify({
        type: 'article-journal',
        DOI: '10.1000/light',
        title: 'Light and growth',
        author: [{ family: 'Light', given: 'Ann' }],
        issued: { 'date-parts': [[2001]] },
      }),
    })
  );
  await page.route('http://localhost:8080/v1/**', async (route) => {
    const text = route.request().postData()!;
    model.push(text);
    const content = text.includes('You screen search results')
      ? '{"papers":[{"n":1,"relevance":95,"why":"It measured growth with and without light."},{"n":2,"relevance":10,"why":"Rocks."}]}'
      : '{"queries":["plant growth light"]}';
    await route.fulfill({
      headers: { ...cors, 'content-type': 'text/event-stream' },
      body: `data: ${JSON.stringify({ choices: [{ delta: { content } }] })}\n\ndata: [DONE]\n\n`,
    });
  });
  return { asked, model };
}

const finder = (page: Page) => page.locator('literature-search > details.lit');

async function open(page: Page) {
  await page.goto('/');
  await editorReady(page);
  await openView(page, 'References');
  await finder(page).getByText('Find papers', { exact: true }).first().click();
}

test('a question finds papers without a model, and Add puts one in the library', async ({
  page,
}) => {
  const { asked, model } = await mock(page);
  await open(page);
  const panel = finder(page);
  await expect(
    panel.getByRole('checkbox', { name: 'screened' })
  ).toBeDisabled();
  expect(asked).toEqual([]);
  await panel.getByLabel('Research question').fill(QUESTION);
  await panel.getByRole('button', { name: 'Find papers' }).click();
  await expect(panel.getByRole('status')).toHaveText(
    '2 papers found, ranked by the words of your question. Semantic Scholar is busy (429).'
  );
  expect(model).toEqual([]);
  // The keywords only, to each index once.
  expect(asked).toHaveLength(3);
  for (const url of asked) {
    expect(url).toContain('plants+need+light+grow');
    expect(url).not.toContain('Do+');
  }
  const items = panel.getByRole('list', { name: 'Papers found' });
  await expect(items.getByRole('listitem')).toHaveCount(2);
  const first = items.getByRole('listitem').first();
  await expect(first).toContainText(
    'Light · 2001 · Journal of Light · cited 12 times'
  );
  await expect(
    first.getByRole('link', { name: 'Light and growth', exact: true })
  ).toHaveAttribute('href', 'https://doi.org/10.1000/light');
  await first
    .getByRole('button', { name: 'Add “Light and growth” to references.bib' })
    .click();
  await expect(first).toContainText(
    'In your library: \\citep{light_light_2001}'
  );
  await expect(first.getByRole('button', { name: /^Add/ })).toHaveCount(0);
});

test('with Zotero connected, Add puts the paper there too; a refusal can be tried again', async ({
  page,
}) => {
  await mock(page);
  const sent: { csl: unknown }[] = [];
  let refuse = true;
  await page.route('http://127.0.0.1:23119/latex-emulator/mcp', (route) => {
    const { id, method, params } = route.request().postDataJSON();
    if (method === 'items/add') sent.push(params);
    const result =
      method === 'pair/request'
        ? { token: 'T'.repeat(43) }
        : method === 'initialize'
          ? { serverInfo: { version: '0.5.0' }, _meta: {} }
          : method === 'items/add'
            ? refuse
              ? {
                  isError: true,
                  content: [{ type: 'text', text: 'Zotero is busy.' }],
                }
              : { structuredContent: { key: 'LIGHT234', existed: false } }
            : { structuredContent: { suggestions: [] } };
    return route.fulfill({
      headers: cors,
      json: { jsonrpc: '2.0', id, result },
    });
  });
  await open(page);
  const panel = finder(page);
  const both = panel.getByLabel(/Add papers to Zotero as well/);
  await expect(both).not.toBeChecked();
  await page.getByText('Zotero plugin', { exact: true }).click();
  await page
    .getByRole('region', { name: 'Zotero plugin' })
    .getByRole('button', { name: 'Connect' })
    .click();
  await expect(both).toBeChecked();

  await panel.getByLabel('Research question').fill(QUESTION);
  await panel.getByRole('button', { name: 'Find papers' }).click();
  const first = panel.getByRole('listitem').first();
  await first.getByRole('button', { name: /to references\.bib/ }).click();
  await expect(panel.getByRole('status')).toHaveText(
    'Not added to Zotero: Zotero is busy.'
  );
  await expect(first).toContainText('In your library');
  refuse = false;
  await first
    .getByRole('button', { name: 'Add “Light and growth” to Zotero' })
    .click();
  await expect(panel.getByRole('status')).toHaveText(
    'Added “Light and growth” to Zotero.'
  );
  await expect(first.getByRole('button', { name: /^Add/ })).toHaveCount(0);
  expect(sent).toHaveLength(2);
  expect(sent[1].csl).toMatchObject({
    type: 'article-journal',
    title: 'Light and growth',
    DOI: '10.1000/light',
    author: [{ family: 'Light', given: 'Ann' }],
    abstract: 'Plants need light.',
  });
});

test('with a model: it words the search, screens, and gives its reasons', async ({
  page,
}) => {
  const { asked, model } = await mock(page);
  await page.goto('/');
  await editorReady(page);
  await openView(page, 'Assistant setup');
  await page
    .getByRole('radio', { name: 'Use Local server (llama.cpp)' })
    .check();
  await openView(page, 'References');
  const panel = finder(page);
  await panel.getByText('Find papers', { exact: true }).first().click();
  await expect(
    panel.getByRole('checkbox', { name: /screen the results/ })
  ).toBeChecked();
  await panel.getByLabel('Research question').fill(QUESTION);
  await panel.getByLabel('Research question').press('Enter');
  await expect(panel.getByRole('status')).toContainText(
    '1 of the 2 papers found looks worth reading.'
  );
  expect(model).toHaveLength(2);
  expect(asked.every((u) => u.includes('plant+growth+light'))).toBe(true);
  // The document stays here.
  expect(model.join()).not.toContain('documentclass');
  const items = panel.getByRole('listitem');
  await expect(items).toHaveCount(1);
  await expect(items).toContainText(
    'It measured growth with and without light.'
  );
  await panel.getByRole('button', { name: 'Show 1 more' }).click();
  await expect(items).toHaveCount(2);
  await expect(items.last()).toContainText('Rocks, plants and light');
});

test('papers are indexed on this device and asked: an added abstract, then full text from Zotero', async ({
  page,
}) => {
  await mock(page);
  const embedded: string[] = [];
  await page.route('http://localhost:8081/v1/embeddings', (route) => {
    const { input } = route.request().postDataJSON() as { input: string[] };
    embedded.push(...input);
    return route.fulfill({
      headers: cors,
      json: {
        model: 'tiny',
        data: input.map((t, index) => ({
          index,
          embedding: /photosynthesis|chlorophyll/i.test(t) ? [1, 0] : [0, 1],
        })),
      },
    });
  });
  await page.route('http://127.0.0.1:23119/latex-emulator/mcp', (route) => {
    const { id, method, params } = route.request().postDataJSON();
    const tools: Record<string, unknown> = {
      search_items: {
        items:
          params.arguments?.query === 'Light and growth'
            ? [{ key: 'LIGHT234', title: 'Light and growth', citationKey: '' }]
            : [],
      },
      get_fulltext: {
        parts: [
          {
            offset: 0,
            page: 1,
            text: 'Methods.\fChlorophyll absorbs red light.',
          },
        ],
        nextOffset: null,
      },
    };
    const result =
      method === 'pair/request'
        ? { token: 'T'.repeat(43) }
        : method === 'initialize'
          ? { serverInfo: { version: '0.4.0' }, _meta: {} }
          : { structuredContent: tools[params.name] };
    return route.fulfill({
      headers: cors,
      json: { jsonrpc: '2.0', id, result },
    });
  });
  await open(page);
  await finder(page).getByLabel('Research question').fill(QUESTION);
  await finder(page).getByRole('button', { name: 'Find papers' }).click();
  await finder(page)
    .getByRole('button', { name: /Add “Light and growth”/ })
    .click();
  await expect(finder(page)).toContainText('In your library');

  const recall = page.locator('paper-recall');
  await recall.getByText('Ask your papers', { exact: true }).click();
  await expect(recall.getByRole('status').first()).toHaveText(
    '1 paper indexed: 1 with its abstract only.'
  );
  const question = recall.getByLabel('Question for your papers');
  const ask = async (q: string) => {
    await question.fill(q);
    await question.press('Enter');
  };
  const passages = recall.getByRole('list', { name: 'Passages' });
  await ask('what do plants need');
  await expect(passages.getByRole('listitem')).toHaveText(
    /Light 2001 · Light and growth · abstract\s*Plants need light\.\s*\\citep\{light_light_2001\}/
  );
  await ask('photosynthesis');
  await expect(recall).toContainText('No passage found.');

  // Its text, with Zotero connected, and by meaning.
  await page.getByText('Zotero plugin', { exact: true }).click();
  const plugin = page.getByRole('region', { name: 'Zotero plugin' });
  await plugin.getByRole('button', { name: 'Connect' }).click();
  await expect(plugin).toContainText('Connected to Zotero');
  await recall.getByText('Find by meaning (optional)').click();
  const server = recall.getByLabel('Embedding server');
  await server.fill('https://example.com/v1');
  await server.press('Tab');
  expect(
    await server.evaluate((el: HTMLInputElement) => el.validity.valid)
  ).toBe(false);
  await server.fill('http://localhost:8081/v1/');
  await server.press('Tab');
  await recall.getByRole('button', { name: 'Index my papers' }).click();
  await expect(recall.getByRole('status').first()).toContainText(
    'with its full text'
  );
  await ask('photosynthesis');
  await expect(passages.getByRole('listitem').first()).toContainText(
    'page 2 of the file'
  );
  await expect(passages).toContainText('Chlorophyll absorbs red light.');

  // Kept over a reload.
  await page.reload();
  await editorReady(page);
  await recall.getByText('Ask your papers', { exact: true }).click();
  await ask('chlorophyll');
  await expect(passages).toContainText('Chlorophyll absorbs red light.');
});

test('the assistant finds a passage in the author’s papers, with the key to cite', async ({
  page,
}) => {
  await mock(page);
  const bodies: { messages: { role: string; content: string }[] }[] = [];
  await page.route('http://localhost:8080/v1/**', (route) => {
    bodies.push(route.request().postDataJSON());
    const delta =
      bodies.length === 1
        ? {
            tool_calls: [
              {
                index: 0,
                id: 'call_1',
                function: {
                  name: 'recall_papers',
                  arguments: '{"query":"what do plants need"}',
                },
              },
            ],
          }
        : { content: 'Plants need light \\citep{light_light_2001}.' };
    return route.fulfill({
      headers: { ...cors, 'content-type': 'text/event-stream' },
      body: `data: ${JSON.stringify({ choices: [{ delta }] })}\n\ndata: [DONE]\n\n`,
    });
  });
  await open(page);
  await finder(page).getByLabel('Research question').fill(QUESTION);
  await finder(page).getByRole('button', { name: 'Find papers' }).click();
  await finder(page)
    .getByRole('button', { name: /Add “Light and growth” to references/ })
    .click();
  await expect(finder(page)).toContainText('In your library');
  await openView(page, 'Assistant setup');
  await page
    .getByRole('radio', { name: 'Use Local server (llama.cpp)' })
    .check();
  await page.getByRole('button', { name: 'Assistant', exact: true }).click();
  const chat = page.getByRole('complementary', { name: 'Assistant' });
  const message = chat.getByLabel('Message the assistant');
  await message.fill('What do my papers say plants need?');
  await message.press('ControlOrMeta+Enter');
  await expect(chat).toContainText('Plants need light \\citep');
  const answer = bodies[1].messages.at(-1)!;
  expect(answer.role).toBe('tool');
  expect(JSON.parse(answer.content)).toEqual({
    passages: [
      {
        key: 'light_light_2001',
        title: 'Light and growth',
        authors: 'Light',
        year: '2001',
        from: 'abstract',
        text: 'Plants need light.',
      },
    ],
  });
});
