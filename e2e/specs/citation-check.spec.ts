import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import { editorReady, setSource } from '../support/editor.ts';
import { openView } from '../support/views.ts';

/**
 * The citation checker (ADR 0039): each citing sentence against what its
 * source says, and each cited work for retraction notices. Findings are
 * comments. The model, Zotero, doi.org and Crossref are mocked.
 */

const S1 = 'Plants need light to grow \\cite{light_light_2001}.';
const S2 = 'Rocks need light to grow \\cite{light_light_2001}.';
const SOURCE = `\\documentclass{article}\n\\begin{document}\n${S1}\n\n${S2}\n\\bibliographystyle{plain}\n\\bibliography{references}\n\\end{document}\n`;
const cors = { 'access-control-allow-origin': '*' };

async function mock(page: Page) {
  const asked: { messages: { role: string; content: string }[] }[] = [];
  const crossref: string[] = [];
  await page.route('https://doi.org/**', (route) =>
    route.fulfill({
      headers: cors,
      contentType: 'application/vnd.citationstyles.csl+json',
      body: JSON.stringify({
        type: 'article-journal',
        DOI: '10.1000/light',
        title: 'Light',
        author: [{ family: 'Light', given: 'A.' }],
        issued: { 'date-parts': [[2001]] },
      }),
    })
  );
  await page.route('https://api.crossref.org/**', (route) => {
    crossref.push(route.request().url());
    return route.fulfill({
      headers: cors,
      json: {
        message: {
          'updated-by': [
            {
              DOI: '10.1000/notice',
              type: 'retraction',
              source: 'retraction-watch',
              updated: { 'date-parts': [[2020, 1, 2]] },
            },
          ],
        },
      },
    });
  });
  await page.route('http://localhost:8080/v1/**', async (route) => {
    const body = route.request().postDataJSON();
    asked.push(body);
    const content = body.messages.at(-1).content.includes('<sentence>\nRocks')
      ? '{"verdict":"contradicted","quote":"Rocks do not grow in light.","reason":"The study found no growth in rocks."}'
      : '{"verdict":"supported"}';
    await route.fulfill({
      headers: { ...cors, 'content-type': 'text/event-stream' },
      body: `data: ${JSON.stringify({ choices: [{ delta: { content } }] })}\n\ndata: [DONE]\n\n`,
    });
  });
  await page.route(
    'http://127.0.0.1:23119/latex-emulator/mcp',
    async (route) => {
      const { id, method, params } = route.request().postDataJSON();
      const tools: Record<string, unknown> = {
        search_items: {
          items: [{ key: 'LIGHT234', title: 'Light', citationKey: 'x' }],
        },
        get_item: { item: { fields: {} } },
        get_annotations: { annotations: [], more: false },
        get_fulltext: {
          parts: [
            {
              offset: 0,
              page: 4,
              text: 'Rocks do not grow in light. Plants do.',
            },
          ],
        },
      };
      const result =
        method === 'pair/request'
          ? { token: 'T'.repeat(43) }
          : method === 'initialize'
            ? { serverInfo: { version: '0.4.0' }, _meta: {} }
            : { structuredContent: tools[params.name] };
      await route.fulfill({
        headers: cors,
        json: { jsonrpc: '2.0', id, result },
      });
    }
  );
  return { asked, crossref };
}

test('Check citations: retractions and unsupported claims become comments; the rest is only counted', async ({
  page,
}) => {
  const { asked, crossref } = await mock(page);
  await page.goto('/');
  await editorReady(page);
  await setSource(page, SOURCE);
  await openView(page, 'References');
  await page.getByLabel('DOI or URL').fill('10.1000/light');
  await page
    .getByRole('form', { name: 'Add reference' })
    .getByRole('button', { name: 'Add' })
    .click();
  await expect(page.getByText(/light_light_2001/).first()).toBeVisible();

  await openView(page, 'Comments');
  const group = page.getByRole('group', { name: 'Citation check' });
  const status = group.getByRole('status');
  const threads = page
    .getByRole('list', { name: 'Comment threads' })
    .locator('.comment-thread');
  // Nothing is asked of anyone before the click.
  expect(crossref).toEqual([]);
  await group.getByRole('button', { name: 'Check citations' }).click();
  await expect(status).toContainText(
    'Checked 2 citations for retractions only: 1 comment left.'
  );
  await expect(status).toContainText('Let the assistant read this document');
  expect(crossref).toEqual(['https://api.crossref.org/v1/works/10.1000/light']);
  expect(asked).toEqual([]);
  await expect(threads).toContainText(
    'this work has been retracted (2020-01-02, according to Retraction Watch)'
  );

  // With Zotero connected and the document allowed: the claims too.
  await openView(page, 'References');
  await page.getByText('Zotero plugin', { exact: true }).click();
  const plugin = page.getByRole('region', { name: 'Zotero plugin' });
  await plugin.getByRole('button', { name: 'Connect' }).click();
  await expect(plugin).toContainText('Connected to Zotero');
  await openView(page, 'Assistant setup');
  await page
    .getByRole('radio', { name: 'Use Local server (llama.cpp)' })
    .check();
  const assistant = page.getByRole('complementary', { name: 'Assistant' });
  if (!(await assistant.isVisible()))
    await page.getByRole('button', { name: 'Assistant', exact: true }).click();
  await assistant
    .getByRole('checkbox', { name: 'Let the assistant read this document' })
    .check();
  await openView(page, 'Comments');
  await group.getByRole('button', { name: 'Check citations' }).click();
  await expect(status).toHaveText(
    'Checked 2 citations: 1 comment left. 1 supported.'
  );
  await expect(threads).toHaveCount(2);
  const finding = threads.filter({ hasText: 'Citation check' });
  await expect(finding).toContainText('Rocks need light to grow');
  await expect(finding).toContainText(
    'The source: “Rocks do not grow in light.” (page 4 of the file)'
  );
  expect(asked).toHaveLength(2);
  // Only the sentence and the source go to the model, not the document.
  expect(JSON.stringify(asked[0])).not.toContain('Rocks need light');

  // Again: nothing changed, so nothing is sent.
  await group.getByRole('button', { name: 'Check citations' }).click();
  await expect(status).toContainText('2 unchanged since the last check');
  expect(asked).toHaveLength(2);
  await expect(threads).toHaveCount(2);
});
