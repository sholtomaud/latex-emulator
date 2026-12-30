import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import { editorInput, editorReady } from '../support/editor.ts';
import { connectZotero, fakeZotero } from '../support/zotero.ts';

/**
 * Searching Zotero from the command list (#229): add a result to the .bib
 * file, or open it in Zotero, from the keyboard. Zotero is mocked.
 */

const items = [
  {
    key: 'ABCD1234',
    csl: {
      id: 'a',
      type: 'book',
      title: 'Environmental accounting',
      author: [{ family: 'Odum', given: 'Howard T.' }],
      issued: { 'date-parts': [['1996']] },
    },
  },
  {
    key: 'EFGH5678',
    csl: {
      id: 'b',
      type: 'article-journal',
      title: 'A new view of soils',
      author: [
        { family: 'Brown', given: 'Mark T.' },
        { family: 'Ulgiati', given: 'Sergio' },
      ],
      issued: { 'date-parts': [[2004, 10]] },
    },
  },
];

const box = (page: Page) => page.getByRole('dialog', { name: 'Search Zotero' });
const query = (page: Page) =>
  box(page).getByRole('combobox', { name: 'Search Zotero' });
const hits = (page: Page) => box(page).getByRole('option');
const said = (page: Page, text: string | RegExp) =>
  page.getByRole('status').filter({ hasText: text });

async function openSearch(page: Page) {
  await editorInput(page).focus();
  await page.keyboard.press('ControlOrMeta+Shift+p');
  await page
    .getByRole('combobox', { name: 'Find a command' })
    .fill('search zotero');
  await page.keyboard.press('Enter');
  await expect(query(page)).toBeFocused();
}

/** The zotero:// links followed, kept from leaving the page. */
const watchLinks = (page: Page) =>
  page.evaluate(() => {
    const w = window as unknown as { followed: string[] };
    w.followed = [];
    window.addEventListener('click', (e) => {
      const a = (e.target as Element).closest('a');
      if (!a?.href.startsWith('zotero:')) return;
      w.followed.push(a.href);
      e.preventDefault();
    });
  });
const followed = (page: Page) =>
  page.evaluate(() => (window as unknown as { followed: string[] }).followed);

const references = (page: Page) =>
  page
    .getByRole('region', { name: 'Bibliography' })
    .getByRole('listitem')
    .filter({ hasText: 'references.bib' });

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1500, height: 900 });
  await page.goto('/');
  await editorReady(page);
});

test('find an item and add it to the .bib file, from the keyboard', async ({
  page,
}) => {
  const calls = await fakeZotero(page, () => ({ items }));
  await connectZotero(page);
  await openSearch(page);
  await query(page).pressSequentially('soils');
  // Nothing is sent while typing.
  expect(calls.filter((c) => c.method === 'tools/call')).toEqual([]);
  await page.keyboard.press('Enter');
  await expect(hits(page)).toHaveText([
    /Environmental accounting\s*Odum, 1996/,
    /A new view of soils\s*Brown and Ulgiati, 2004/,
  ]);
  expect(calls.at(-1)!.params).toMatchObject({
    name: 'search_items',
    arguments: { query: 'soils' },
  });
  await expect(references(page)).toContainText('5 entries');
  await page.keyboard.press('ArrowDown');
  await expect(box(page).getByRole('option', { selected: true })).toContainText(
    'A new view of soils'
  );
  await page.keyboard.press('Enter');
  await expect(box(page)).toBeHidden();
  await expect(
    said(page, /Added brown_\w+ to references\.bib\. Cite it with \\citep/)
  ).not.toHaveCount(0);
  await expect(references(page)).toContainText('6 entries');
  await expect(editorInput(page)).toBeFocused();

  // Again: it is there already, and isn't added twice.
  await openSearch(page);
  await query(page).fill('soils');
  await page.keyboard.press('Enter');
  await expect(hits(page).nth(1)).toContainText('In references.bib');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(said(page, /is already in references\.bib/)).toBeVisible();
  await expect(references(page)).toContainText('6 entries');
});

test('open an item in Zotero: Ctrl/⌘+Enter, or the button', async ({
  page,
}) => {
  await fakeZotero(page, () => ({ items }));
  await connectZotero(page);
  await watchLinks(page);
  await openSearch(page);
  await expect(box(page).getByRole('link')).toHaveCount(0);
  await query(page).fill('odum');
  await page.keyboard.press('Enter');
  await expect(hits(page)).toHaveCount(2);
  await page.keyboard.press('ControlOrMeta+Enter');
  expect(await followed(page)).toEqual([
    'zotero://select/library/items/ABCD1234',
  ]);
  // The search is still there to come back to.
  await hits(page).nth(1).click();
  await box(page).getByRole('link', { name: 'Open in Zotero' }).click();
  expect((await followed(page))[1]).toBe(
    'zotero://select/library/items/EFGH5678'
  );
  await box(page)
    .getByRole('button', { name: /Add to references\.bib/ })
    .click();
  await expect(said(page, /Added brown_/)).not.toHaveCount(0);
});

test('a changed search is a new one; Zotero’s problems are said', async ({
  page,
}) => {
  let fail = false;
  await fakeZotero(page, () =>
    fail ? new Error('Zotero could not do that: busy') : { items }
  );
  await connectZotero(page);
  await openSearch(page);
  await query(page).fill('odum');
  await page.keyboard.press('Enter');
  await expect(hits(page)).toHaveCount(2);
  await query(page).fill('odum 1996');
  await expect(hits(page)).toHaveCount(0);
  fail = true;
  await page.keyboard.press('Enter');
  await expect(box(page).getByRole('status')).toHaveText(
    'Zotero could not do that: busy'
  );
  await page.keyboard.press('Escape');
  await expect(box(page)).toBeHidden();
  await expect(editorInput(page)).toBeFocused();
});

test('not connected: it says how to connect', async ({ page }) => {
  await page.route('http://localhost:23119/**', (route) => route.abort());
  await openSearch(page);
  await query(page).fill('odum');
  await page.keyboard.press('Enter');
  await expect(box(page).getByRole('status')).toContainText(
    'Connect our Zotero plugin'
  );
});
