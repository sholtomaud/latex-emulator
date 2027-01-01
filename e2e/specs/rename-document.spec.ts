import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import { editorReady } from '../support/editor.ts';
import { openView } from '../support/views.ts';

/** The open document's name in the toolbar, renamed in place (#245). */

const name = (page: Page) =>
  page
    .getByRole('banner')
    .getByRole('button', { name: /^Rename the document/ });
const input = (page: Page) =>
  page.getByRole('banner').getByLabel('Name of this document');
const inExplorer = (page: Page, doc: string) =>
  page
    .getByRole('navigation', { name: 'Documents' })
    .getByRole('button', { name: doc, exact: true });

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await editorReady(page);
  await expect(name(page)).toContainText('A Short Example');
});

test('click the name, type, Enter: renamed here and in the Explorer', async ({
  page,
}) => {
  await openView(page, 'Explorer');
  await name(page).click();
  await expect(input(page)).toBeFocused();
  await expect(input(page)).toHaveValue('A Short Example');
  // All of it is selected: typing replaces it.
  await page.keyboard.type('Maximum power');
  await page.keyboard.press('Enter');
  await expect(name(page)).toContainText('Maximum power');
  await expect(name(page)).toBeFocused();
  await expect(inExplorer(page, 'Maximum power')).toBeVisible();

  // And the other way round.
  await inExplorer(page, 'Maximum power').dblclick();
  await page.keyboard.type('Emergy');
  await page.keyboard.press('Enter');
  await expect(name(page)).toContainText('Emergy');
  await page.reload();
  await expect(name(page)).toContainText('Emergy');
});

test('clicking away saves; Escape and an empty name keep the old one', async ({
  page,
}) => {
  await name(page).focus();
  await page.keyboard.press('Enter');
  await input(page).fill('Not this');
  await page.keyboard.press('Escape');
  await expect(name(page)).toContainText('A Short Example');
  await expect(name(page)).toBeFocused();

  await name(page).click();
  await input(page).fill('   ');
  await page.keyboard.press('Enter');
  await expect(name(page)).toContainText('A Short Example');

  await name(page).click();
  await input(page).fill('Clicked away');
  await page.locator('latex-editor .monaco-editor').click();
  await expect(name(page)).toContainText('Clicked away');
});

test('from the command list', async ({ page }) => {
  await page.keyboard.press('F1');
  await page.keyboard.type('rename');
  await page.keyboard.press('Enter');
  await expect(input(page)).toBeFocused();
});
