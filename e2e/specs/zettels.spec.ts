import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import { editorReady, setSource } from '../support/editor.ts';
import { openView } from '../support/views.ts';
import { connectZotero, fakeZotero } from '../support/zotero.ts';

/**
 * The Zettels view (ADR 0070): the author's notes in Zotero, beside the
 * text that draws on them. The plugin is mocked; the real one is tested in
 * zotero-plugin/integration.
 */

const SOURCE = `\\documentclass{article}
\\usepackage{natbib}
\\begin{document}
\\section{Energy}
Systems run on energy.

\\section{Growth}
Growth ends.
\\end{document}
`;

const ODUM = {
  key: 'ABCD2345',
  title: 'Environmental Accounting',
  citationKey: 'odum_environmental_1996',
};
const zettel = (id: string, title: string, more = {}) => ({
  id,
  key: `KEY0000${id}`,
  title,
  body: '',
  tags: [] as string[],
  links: [] as string[],
  sources: [] as (typeof ODUM)[],
  ...more,
});
const KASTEN = [
  zettel('1', 'Energy is the currency of systems', { links: ['2'] }),
  zettel('1a', 'Emergy counts the energy it took', {
    body: 'Odum’s measure.',
    sources: [ODUM],
  }),
  zettel('2', 'Growth has limits', { links: ['1'] }),
  zettel('3', 'An agent’s idea', { tags: ['zk/inbox'], body: 'Perhaps.' }),
  zettel('4', 'An agent’s bad idea', { tags: ['zk/inbox'] }),
];

const panel = (page: Page) =>
  page.getByRole('region', { name: 'Zettels', exact: true });
const all = (page: Page) => page.getByRole('region', { name: 'All zettels' });
const here = (page: Page) =>
  page.getByRole('region', { name: 'This paragraph' });
const open = (page: Page, name: RegExp) =>
  all(page).getByRole('button', { name }).click();
const source = (page: Page) =>
  page.evaluate(
    () =>
      (document.querySelector('latex-editor') as unknown as { value: string })
        .value
  );
/** Put the caret in a line of the source. */
const click = (page: Page, text: string) =>
  page.locator('latex-editor .view-line', { hasText: text }).click();

async function start(page: Page) {
  const calls = await fakeZotero(page, ({ method, params }) => {
    if (method === 'zettels/list') return { zettels: KASTEN };
    if (params.name === 'search_items')
      return {
        items: [
          {
            citationKey: ODUM.citationKey,
            csl: {
              type: 'book',
              title: ODUM.title,
              author: [{ family: 'Odum', given: 'H. T.' }],
              issued: { 'date-parts': [[1996]] },
            },
          },
        ],
      };
    return {};
  });
  await page.goto('/');
  await editorReady(page);
  await setSource(page, SOURCE);
  await connectZotero(page);
  await openView(page, 'Zettels');
  await expect(all(page)).toContainText('All zettels (5)');
  return calls;
}

test('without a connection it says how to make one, and asks Zotero nothing', async ({
  page,
}) => {
  const calls = await fakeZotero(page, () => ({}));
  await page.goto('/');
  await editorReady(page);
  await openView(page, 'Zettels');
  await panel(page).getByRole('button', { name: 'Connect Zotero' }).click();
  await expect(
    page.getByRole('region', { name: 'Zotero plugin' })
  ).toBeVisible();
  expect(calls).toHaveLength(0);
});

test('browse, search, follow links and link two notes', async ({ page }) => {
  const calls = await start(page);
  const query = page.getByLabel('Search zettels');
  await query.fill('odum measure');
  await expect(all(page).getByRole('listitem')).toHaveCount(1);
  await open(page, /^1a Emergy/);
  await expect(all(page)).toContainText('Odum’s measure.');
  await expect(all(page)).toContainText('(odum_environmental_1996)');

  await all(page).getByLabel('Link to another zettel').fill('2');
  await all(page).getByRole('button', { name: 'Link', exact: true }).click();
  const links = all(page).getByRole('list', { name: 'Linked zettels' });
  await expect(links).toContainText('2 Growth has limits');
  expect(calls.at(-1)!.params).toMatchObject({
    name: 'zettel_link',
    arguments: { id: '1a', zettel: '2' },
  });

  await links.getByRole('button', { name: /^2 Growth/ }).click();
  await expect(query).toHaveValue('2');
  await expect(links).toContainText('1 Energy');
  await links.getByRole('button', { name: 'Unlink 2 and 1a' }).click();
  await expect(links).not.toContainText('1a');
});

test('a paragraph is linked to a note, which the graph shows, and stays linked', async ({
  page,
}) => {
  await start(page);
  await click(page, 'Growth ends.');
  await expect(here(page)).toContainText('No zettels linked');
  await open(page, /^2 Growth/);
  await all(page)
    .getByRole('button', { name: 'Link to this paragraph' })
    .click();
  await expect(here(page)).toContainText('2 Growth has limits');

  const graph = page.getByRole('region', { name: 'Around this section' });
  await expect(graph).toContainText('Around “Growth”');
  await expect(graph.getByRole('button')).toHaveCount(2);
  await graph.getByRole('button', { name: '1 Energy' }).press('Enter');
  await expect(page.getByLabel('Search zettels')).toHaveValue('1');

  // Not in the other paragraph.
  await click(page, 'Systems run');
  await expect(here(page)).toContainText('No zettels linked');
  await expect(graph).toContainText('Around “Energy”');

  // The link is the app's, not the document's, and outlives a reload.
  expect(await source(page)).toBe(SOURCE);
  await page.waitForTimeout(700); // saved after a pause
  await page.reload();
  await editorReady(page);
  await click(page, 'Growth ends.');
  await expect(here(page)).toContainText('2 Growth has limits');
  await here(page)
    .getByRole('button', { name: /^Unlink 2/ })
    .click();
  await expect(here(page)).toContainText('No zettels linked');
});

test('a note becomes a cited paragraph, by its button or by dragging', async ({
  page,
}) => {
  await start(page);
  await click(page, 'Systems run');
  await open(page, /^1a Emergy/);
  await all(page).getByRole('button', { name: 'Use in the text' }).click();
  const paragraph =
    'Emergy counts the energy it took.\nOdum’s measure \\citep{odum_environmental_1996}.'.replace(
      '’',
      "'"
    );
  const used = SOURCE.replace('energy.\n', `energy.\n\n${paragraph}\n`);
  await expect.poll(() => source(page)).toBe(used);
  await expect(here(page)).toContainText('1a Emergy');
  // The work it cites joined the four the first references file starts with.
  await openView(page, 'References');
  await expect(page.locator('.bib-item')).toContainText('5 entries');
  await openView(page, 'Zettels');

  await all(page)
    .getByRole('listitem')
    .filter({ hasText: '2 Growth has limits' })
    .dragTo(
      page.locator('latex-editor .view-line', { hasText: 'Growth ends.' })
    );
  await expect
    .poll(() => source(page))
    .toBe(used.replace('ends.\n', 'ends.\n\nGrowth has limits.\n'));
  await expect(here(page)).toContainText('2 Growth');
});

test('the inbox: an agent’s note is accepted, or goes to the trash', async ({
  page,
}) => {
  const calls = await start(page);
  const inbox = panel(page).locator('.zettels-inbox');
  await expect(inbox).toContainText('Inbox (2)');
  await inbox.getByText('Inbox (2)').click();
  await expect(inbox).toContainText('Perhaps.');
  await inbox.getByRole('button', { name: 'Accept 3' }).click();
  await expect(inbox).toContainText('Inbox (1)');
  expect(calls.at(-1)!.params).toMatchObject({
    name: 'zettel_tag',
    arguments: { id: '3', remove: ['zk/inbox'] },
  });
  await inbox.getByRole('button', { name: 'Reject 4' }).click();
  await expect(inbox).toBeHidden();
  expect(calls.at(-1)).toMatchObject({
    method: 'zettels/reject',
    params: { key: 'KEY00004' },
  });
  await expect(all(page)).toContainText('All zettels (4)');
});
