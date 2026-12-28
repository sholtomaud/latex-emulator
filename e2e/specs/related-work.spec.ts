import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import { editorReady, setSource } from '../support/editor.ts';
import { openView } from '../support/views.ts';

/**
 * The related-work radar (ADR 0058). The indexes, DataCite, doi.org and the
 * model are mocked.
 */

const cors = { 'access-control-allow-origin': '*' };
const SOURCE = `\\documentclass{article}
\\usepackage{natbib}
\\title{Light and growth in plants}
\\author{Me Self}
\\begin{document}
\\maketitle
\\begin{abstract}
A private number is 4711. Plants grow in light.
\\end{abstract}
\\bibliographystyle{plainnat}
\\bibliography{references}
\\end{document}
`;
const year = new Date().getFullYear();

async function mock(page: Page) {
  const sent: string[] = [];
  const model: string[] = [];
  const work = (title: string, doi: string, name: string, orcid?: string) => ({
    display_name: title,
    doi: `https://doi.org/${doi}`,
    publication_year: year,
    authorships: [
      {
        author: { display_name: name, orcid },
        institutions: [{ display_name: 'MIT' }],
      },
    ],
    abstract_inverted_index: { Plants: [0], grow: [1], in: [2], 'light.': [3] },
  });
  await page.route(
    /https:\/\/(api\.openalex|api\.crossref|api\.semanticscholar)\.org\//,
    (route) => {
      const url = route.request().url();
      sent.push(url);
      return route.fulfill({
        headers: cors,
        json: url.includes('openalex')
          ? {
              results: [
                work(
                  'Plants need light',
                  '10.1000/light',
                  'Ann Light',
                  'https://orcid.org/0000-0001-2345-6789'
                ),
                work('Rocks in plants', '10.1000/rocks', 'Bo Stone'),
              ],
            }
          : {},
      });
    }
  );
  await page.route('https://api.datacite.org/**', (route) =>
    route.fulfill({
      headers: cors,
      json: {
        data: [
          {
            attributes: {
              doi: '10.5281/zenodo.1',
              titles: [{ title: 'Growth data' }],
              types: { resourceTypeGeneral: 'Dataset' },
            },
          },
        ],
      },
    })
  );
  await page.route('https://doi.org/**', (route) =>
    route.fulfill({
      headers: cors,
      contentType: 'application/vnd.citationstyles.csl+json',
      body: JSON.stringify({
        type: 'article-journal',
        DOI: '10.1000/light',
        title: 'Plants need light',
        author: [{ family: 'Light', given: 'Ann' }],
        issued: { 'date-parts': [[2001]] },
      }),
    })
  );
  await page.route('http://localhost:8080/v1/**', (route) => {
    const text = route.request().postData()!;
    model.push(text);
    const content = text.includes('You compare a researcher')
      ? '{"papers":[{"n":1,"relation":"same","quote":"Plants grow in light.","why":"It reports the same growth."},{"n":2,"relation":"other","why":"Rocks."}]}'
      : '{"queries":["plant growth light"]}';
    return route.fulfill({
      headers: { ...cors, 'content-type': 'text/event-stream' },
      body: `data: ${JSON.stringify({ choices: [{ delta: { content } }] })}\n\ndata: [DONE]\n\n`,
    });
  });
  return { sent, model };
}

const radar = (page: Page) => page.locator('related-work');

test('what has been said already, who works on it, and framing a replication', async ({
  page,
}) => {
  const { sent, model } = await mock(page);
  await page.goto('/');
  await setSource(page, SOURCE);
  await openView(page, 'References');
  const panel = radar(page);
  await panel.getByText('Related work', { exact: true }).click();
  expect(sent).toEqual([]);

  // The assistant may not read this document: close by its words, no more.
  await panel.getByRole('button', { name: 'Look now' }).click();
  await expect(panel.getByRole('status')).toContainText(
    'close to yours by their words. To have them compared with your draft'
  );
  expect(model).toEqual([]);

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
  await openView(page, 'References');
  sent.length = 0;
  await panel
    .getByRole('checkbox', { name: 'Keep looking as I write' })
    .check();
  await expect(panel.getByRole('status')).toHaveText(
    '1 paper close to yours; 1 already reports much the same.'
  );
  expect(sent.every((u) => u.includes('plant+growth+light'))).toBe(true);
  expect(sent.join()).not.toContain('4711');
  await expect(panel).toContainText('Searched for: plant growth light.');
  const found = panel.getByRole('list', { name: 'Related papers' });
  await expect(found.getByRole('listitem')).toHaveCount(1);
  await expect(found).toContainText('Much the same has been said');
  await expect(found).toContainText('It reports the same growth.');
  await expect(found.getByRole('blockquote')).toHaveText(
    'Plants grow in light.'
  );
  const people = panel.getByRole('region', { name: 'People working on this' });
  await expect(people).toContainText(
    '1 group published on this in the last two years.'
  );
  await expect(
    people.getByRole('link', { name: 'ORCID profile of Ann Light' })
  ).toHaveAttribute('href', 'https://orcid.org/0000-0001-2345-6789');

  // The overlap is the point: the original, its data, and a way to say so.
  await found.getByRole('button', { name: /^I’m replicating this/ }).click();
  await expect(panel.getByLabel('This paper is')).toHaveValue('replication');
  await expect(found).toContainText('Reports what you repeat');
  const original = panel.getByRole('region', { name: 'The original study' });
  await expect(
    original.getByRole('link', { name: 'Growth data' })
  ).toHaveAttribute('href', 'https://doi.org/10.5281/zenodo.1');
  await expect(original).toContainText('Registered Report');
  await original
    .getByRole('button', { name: 'Insert: direct replication' })
    .click();
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          (
            document.querySelector('latex-editor') as unknown as {
              value: string;
            }
          ).value
      )
    )
    .toContain('a direct replication of \\citet{light_plants_2001}');
  await expect(found).toContainText(
    'In your library: \\citep{light_plants_2001}'
  );

  // The choices stay with the document.
  await page.reload();
  await editorReady(page);
  await panel.getByText('Related work', { exact: true }).click();
  await expect(panel.getByLabel('This paper is')).toHaveValue('replication');
  await expect(
    panel.getByRole('checkbox', { name: 'Keep looking as I write' })
  ).toBeChecked();
});
