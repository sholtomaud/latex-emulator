import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import { setSource } from '../support/editor.ts';
import { openView } from '../support/views.ts';

/** The direction advisor (#81, ADR 0068). OpenAlex and the feeds are mocked. */

const SOURCE = String.raw`\documentclass{article}
\title{Carbon in drained peatlands}
\begin{document}
\maketitle
A private number is 4711. We developed a low-cost sensor for peat.
\end{document}
`;
const cors = { 'access-control-allow-origin': '*' };
const last = new Date().getFullYear() - 1;
const career = (page: Page) => page.getByRole('tabpanel', { name: 'Career' });

async function mock(page: Page) {
  const sent: string[] = [];
  const group = (key: string, name: string, count: number) => ({
    key: `https://openalex.org/${key}`,
    key_display_name: name,
    count,
  });
  await page.route('https://api.openalex.org/**', (route) => {
    const url = new URL(route.request().url());
    sent.push(decodeURIComponent(url.search));
    const by = url.searchParams.get('group_by') ?? '';
    const recent = url.searchParams.get('filter')?.includes(`>${last - 3}`);
    const topic = url.searchParams.has('search.title_and_abstract');
    const json = url.pathname.startsWith('/sources')
      ? {
          results: [
            {
              id: 'https://openalex.org/S1',
              display_name: 'Peat Letters',
              type: 'journal',
              homepage_url: 'https://peat.example/',
              issn: ['1234-5678'],
              is_oa: true,
            },
          ],
        }
      : by.endsWith('year')
        ? {
            group_by: Array.from({ length: 6 }, (_, i) => ({
              key: String(last - i),
              count: topic ? (i < 3 ? 40 : 10) : 1000,
            })),
          }
        : by === 'primary_topic.id'
          ? {
              group_by: [
                group('T1', 'Bogs', recent ? 60 : 20),
                group('T2', 'Soils', 100),
              ],
            }
          : by === 'primary_location.source.id'
            ? { group_by: [group('S1', 'Peat Letters', 12)] }
            : { group_by: [] };
    return route.fulfill({ headers: cors, json });
  });
  await page.route('**/feeds/*.json', (route) =>
    route.fulfill({
      json: route.request().url().endsWith('journals.json')
        ? { version: 1, journals: [['1234-5678', 9, 'no fee']] }
        : {
            version: 1,
            items: route.request().url().endsWith('consultations.json')
              ? [
                  {
                    id: 'gov-uk:/1',
                    kind: 'consultation',
                    title: 'The future of drained peatlands',
                    url: 'https://www.gov.uk/1',
                  },
                ]
              : [],
          },
    })
  );
  return sent;
}

test('shows where a topic is going and where to send it, sending only its keywords', async ({
  page,
}) => {
  const sent = await mock(page);
  await page.goto('/');
  await setSource(page, SOURCE);
  await openView(page, 'Career');
  await career(page).getByText('Where this work could matter').click();
  const words = career(page).getByLabel('Topic keywords, separated by commas');
  await expect(words).toHaveValue('drained peatlands, carbon');
  expect(sent).toEqual([]);

  await career(page).getByRole('button', { name: 'Look', exact: true }).click();
  const part = (name: string) => career(page).getByRole('region', { name });
  await expect(part('The topic over ten years')).toContainText(
    'It is growing faster than research as a whole.'
  );
  await expect(
    part('The topic over ten years').getByRole('row', { name: String(last) })
  ).toContainText('40');
  await expect(part('Gaining papers')).toContainText('Bogs');
  await expect(part('Already crowded')).toContainText('Soils');
  await expect(part('Journals and conferences')).toContainText(
    'open access · no fee · about 9 weeks to publication'
  );
  await expect(part('Governments asking for evidence')).toContainText(
    'The future of drained peatlands'
  );
  await expect(part('Before you publish')).toContainText('low-cost sensor');
  expect(sent.join()).toContain('"drained+peatlands"');
  expect(sent.join()).not.toMatch(/4711|sensor/);
});

test('says when OpenAlex has had enough for the day', async ({ page }) => {
  await page.route('https://api.openalex.org/**', (route) =>
    route.fulfill({ status: 429, headers: cors, body: '{}' })
  );
  await page.goto('/');
  await setSource(page, SOURCE);
  await openView(page, 'Career');
  await career(page).getByText('Where this work could matter').click();
  await career(page).getByRole('button', { name: 'Look', exact: true }).click();
  await expect(career(page)).toContainText('enter a free OpenAlex key');
});
