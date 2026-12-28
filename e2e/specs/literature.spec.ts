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

const finder = (page: Page) => page.locator('literature-search');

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
  await expect(panel.getByRole('checkbox')).toBeDisabled();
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
  await expect(panel.getByRole('checkbox')).toBeChecked();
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
