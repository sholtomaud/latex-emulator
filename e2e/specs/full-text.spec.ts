import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import { editorReady } from '../support/editor.ts';
import { openView } from '../support/views.ts';

/** Ways to the full text (ADR 0059). OpenAlex and Unpaywall are mocked. */

const cors = { 'access-control-allow-origin': '*' };
const BIB = `@article{light_2001,
  title = {Light and growth}, author = {Light, Ann}, year = 2001,
  journal = {J. Light}, volume = 3, doi = {10.1000/light}
}
@book{odum_1996, title = {Accounting}, author = {Odum, H. T.}, year = 1996, isbn = {0471114421}}
`;

async function open(page: Page) {
  await openView(page, 'References');
  await page
    .locator('full-text')
    .getByText('Read the full text', { exact: true })
    .click();
}

test('a work opens through the university library, its proxy, Scholar, or a free copy', async ({
  page,
}) => {
  const asked: string[] = [];
  await page.route(/https:\/\/api\.(openalex|unpaywall)\.org\//, (route) => {
    asked.push(route.request().url());
    return route.fulfill({
      headers: cors,
      json: route.request().url().includes('unpaywall')
        ? {
            best_oa_location: {
              url_for_pdf: 'https://repo.example.org/light.pdf',
              version: 'acceptedVersion',
            },
          }
        : { best_oa_location: null },
    });
  });
  await page.goto('/');
  await editorReady(page);
  await openView(page, 'References');
  await page.locator('.import-bib-input').setInputFiles({
    name: 'mine.bib',
    mimeType: 'application/x-bibtex',
    buffer: Buffer.from(BIB),
  });
  await open(page);
  const panel = page.locator('full-text');
  const works = panel.getByRole('list', { name: 'Works in your library' });
  await panel.getByLabel('Filter your library').fill('light 2001');
  await expect(works.getByRole('listitem')).toHaveCount(1);
  const work = works.getByRole('listitem');
  // Nothing set up: Scholar, and a free copy on request.
  await expect(work.getByRole('link')).toHaveCount(1);
  await expect(
    work.getByRole('link', { name: 'Google Scholar: “Light and growth”' })
  ).toHaveAttribute(
    'href',
    'https://scholar.google.com/scholar?q=10.1000%2Flight'
  );
  expect(asked).toEqual([]);
  await work.getByRole('button', { name: /^Find a free copy/ }).click();
  await expect(work).toContainText('No free copy found.');
  expect(asked[0]).toContain(
    'https://api.openalex.org/works/doi:10.1000/light'
  );

  await panel.getByText('Your university library', { exact: true }).click();
  const form = panel.getByRole('form', { name: 'Your university library' });
  await form.getByLabel('Link resolver address').fill('javascript:alert(1)');
  await form.getByRole('button', { name: 'Save' }).click();
  await expect(form.getByRole('status')).toContainText('needs a web address');
  await form
    .getByLabel('Link resolver address')
    .fill('https://library.example.edu/openurl?vid=UNI');
  await form
    .getByLabel('EZproxy address')
    .fill('https://login.proxy.example.edu/login?url=');
  await form.getByLabel('Email address').fill('ann@example.edu');
  await form.getByRole('button', { name: 'Save' }).click();
  await expect(form.getByRole('status')).toHaveText('Saved in this browser.');
  const library = work.getByRole('link', { name: /^Your library/ });
  await expect(library).toHaveAttribute(
    'href',
    /^https:\/\/library\.example\.edu\/openurl\?vid=UNI&url_ver=Z39\.88-2004&.*rft_id=info%3Adoi%2F10\.1000%2Flight$/
  );
  await expect(
    work.getByRole('link', { name: /^Publisher, by proxy/ })
  ).toHaveAttribute(
    'href',
    'https://login.proxy.example.edu/login?url=https://doi.org/10.1000/light'
  );
  await work.getByRole('button', { name: /^Find a free copy/ }).click();
  await expect(work.getByRole('link', { name: /^Free copy/ })).toHaveAttribute(
    'href',
    'https://repo.example.org/light.pdf'
  );
  await expect(work).toContainText('accepted manuscript');
  expect(asked[1]).toBe(
    'https://api.unpaywall.org/v2/10.1000/light?email=ann%40example.edu'
  );

  // Kept, and the same for every work.
  await page.reload();
  await editorReady(page);
  await open(page);
  await panel.getByLabel('Filter your library').fill('odum_1996');
  await expect(library).toHaveAttribute('href', /rft\.isbn=0471114421/);
});
