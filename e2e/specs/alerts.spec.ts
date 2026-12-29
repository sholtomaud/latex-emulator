import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import { editorReady, setSource } from '../support/editor.ts';
import { openView } from '../support/views.ts';

/** Funding and tenders that match the document (#79, ADR 0068). */

const SOURCE = String.raw`\documentclass{article}
\title{Carbon in drained peatlands}
\begin{document}
\maketitle
\begin{abstract}
A private number is 4711.
\end{abstract}
\end{document}
`;
const career = (page: Page) => page.getByRole('tabpanel', { name: 'Career' });
const item = (id: string, title: string, more = {}) => ({
  id,
  kind: 'grant',
  title,
  summary: 'What it pays for.',
  funder: 'European Union',
  country: 'EU',
  url: `https://example.org/${id}`,
  closes: '2099-01-31',
  added: '2026-12-01',
  ...more,
});

async function mock(page: Page) {
  const asked: string[] = [];
  const grants = [
    item('eu:1', 'Drained peatlands and climate'),
    item('eu:2', 'Better roads'),
  ];
  await page.route('**/feeds/*.json', (route) => {
    asked.push(route.request().url());
    const tenders = route.request().url().endsWith('tenders.json');
    return route.fulfill({
      json: {
        version: 1,
        collected: new Date().toISOString(),
        sources: [
          {
            id: tenders ? 'uk' : 'eu',
            name: tenders ? 'Find a Tender' : 'EU Portal',
            licence: 'Open',
            collected: new Date().toISOString(),
          },
        ],
        items: tenders
          ? [
              item('uk:1', 'Survey of drained peatlands', {
                kind: 'tender',
                country: 'GB',
              }),
            ]
          : grants,
      },
    });
  });
  return { asked, grants };
}

test('alerts are off until asked for, match on the device, and start a template', async ({
  page,
}) => {
  const { asked, grants } = await mock(page);
  await page.goto('/');
  await setSource(page, SOURCE);
  await openView(page, 'Career');
  await career(page).getByText('Funding and tenders').click();
  expect(asked).toEqual([]);

  await career(page).getByLabel('Look for this document').check();
  await expect(
    career(page).getByLabel('Keywords, separated by commas', { exact: true })
  ).toHaveValue(/drained peatlands/);
  const list = career(page).getByRole('list', {
    name: 'Matching opportunities',
  });
  await expect(list.getByRole('link')).toHaveCount(2);
  await expect(list).toContainText('Drained peatlands and climate');
  await expect(list).not.toContainText('Better roads');
  // Whole files, with nothing of the document or its keywords.
  expect(
    asked.map((url) => new URL(url).pathname + new URL(url).search)
  ).toEqual(['/feeds/grants.json', '/feeds/tenders.json']);

  await career(page)
    .getByLabel('Show', { exact: true })
    .selectOption('Tenders');
  await expect(list.getByRole('link')).toHaveCount(1);
  await career(page)
    .getByLabel('Show', { exact: true })
    .selectOption('Everything');
  await list.getByRole('button', { name: /^Hide “Survey/ }).click();
  await expect(list.getByRole('link')).toHaveCount(1);

  // Another day: one more is listed, and the Career icon says so.
  grants.push(
    item('eu:3', 'Peatlands drained of water', { added: '2026-12-20' })
  );
  await page.waitForTimeout(1500);
  await openView(page, 'Explorer');
  await page.reload();
  await editorReady(page);
  const tab = page.getByRole('tab', { name: 'Career (1 new)' });
  await expect(tab).toBeVisible();
  await tab.click();
  await career(page).getByText('Funding and tenders').click();
  await expect(
    list.getByRole('listitem').filter({ hasText: 'New' })
  ).toHaveCount(1);
  await expect(
    page.getByRole('tab', { name: 'Career', exact: true })
  ).toBeVisible();
});

test('a tender starts from the tender template', async ({ page }) => {
  await mock(page);
  await page.goto('/');
  await setSource(page, SOURCE);
  await openView(page, 'Career');
  await career(page).getByText('Funding and tenders').click();
  await career(page).getByLabel('Look for this document').check();
  await career(page)
    .getByRole('button', { name: 'Start: Tender response' })
    .click();
  await expect(
    page.frameLocator('latex-preview iframe').locator('.latex-page')
  ).toContainText('[');
  await openView(page, 'Explorer');
  await expect(
    page.getByRole('button', { name: 'Tender response', exact: true })
  ).toBeVisible();
});

test('without the feeds, it says so', async ({ page }) => {
  await page.route('**/feeds/*.json', (route) => route.abort());
  await page.goto('/');
  await setSource(page, SOURCE);
  await openView(page, 'Career');
  await career(page).getByText('Funding and tenders').click();
  await career(page).getByLabel('Look for this document').check();
  await expect(career(page)).toContainText('can’t be reached');
});
