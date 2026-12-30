import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import { editorInput, editorReady, setSource } from '../support/editor.ts';

/**
 * The command list (#218): Ctrl/⌘+Shift+P or F1 shows every command with
 * its shortcut; every panel opens and closes from the keyboard, also from
 * inside the rendered page.
 */

const LIST = 'ControlOrMeta+Shift+p';
const list = (page: Page) => page.getByRole('dialog', { name: 'Commands' });
const query = (page: Page) =>
  list(page).getByRole('combobox', { name: 'Find a command' });
const chosen = (page: Page) =>
  list(page).getByRole('option', { selected: true });
const tab = (page: Page, name: string) =>
  page
    .getByRole('tablist', { name: 'Side bar views' })
    .getByRole('tab', { name });
const assistant = (page: Page) =>
  page.getByRole('complementary', { name: 'Assistant' });
const preview = (page: Page) =>
  page.getByRole('region', { name: 'Document preview' });
const editorValue = (page: Page) =>
  page.evaluate(
    () =>
      (document.querySelector('latex-editor') as unknown as { value: string })
        .value
  );

async function run(page: Page, words: string) {
  await page.keyboard.press(LIST);
  await query(page).fill(words);
  await page.keyboard.press('Enter');
  await expect(list(page)).toBeHidden();
}

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1500, height: 900 });
  await page.goto('/');
  await editorReady(page);
});

test('typing "zotero" and Enter lands in the Zotero settings', async ({
  page,
}) => {
  await editorInput(page).focus();
  await page.keyboard.press(LIST);
  await expect(query(page)).toBeFocused();
  await expect(list(page).getByRole('option')).not.toHaveCount(0);
  await query(page).pressSequentially('zotero');
  await expect(chosen(page)).toContainText('Zotero settings');
  await page.keyboard.press('Enter');
  await expect(list(page)).toBeHidden();
  await expect(page.getByLabel('Zotero library')).toBeFocused();
});

test('each command shows its shortcut; arrows choose, Escape goes back to the text', async ({
  page,
}) => {
  await editorInput(page).focus();
  await page.keyboard.press('F1');
  await expect(
    list(page).getByRole('option', { name: /Open the side bar/ })
  ).toContainText('Ctrl+B');
  await expect(
    list(page).getByRole('option', { name: /Open References/ })
  ).toContainText('Ctrl+K R');
  const one = await chosen(page).textContent();
  await page.keyboard.press('ArrowDown');
  await expect(chosen(page)).toHaveCount(1);
  expect(await chosen(page).textContent()).not.toBe(one);
  await expect(query(page)).toHaveAttribute(
    'aria-activedescendant',
    (await chosen(page).getAttribute('id'))!
  );
  await query(page).fill('no such thing');
  await expect(list(page).getByRole('status')).toHaveText(
    'No command has all these words.'
  );
  await page.keyboard.press('Enter');
  await expect(list(page)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(list(page)).toBeHidden();
  await expect(editorInput(page)).toBeFocused();

  // From the toolbar, and closed by its own shortcut.
  await page.getByRole('button', { name: 'Commands' }).click();
  await expect(list(page)).toBeVisible();
  await page.keyboard.press(LIST);
  await expect(list(page)).toBeHidden();
});

test('panels open and close from the keyboard, and the editor keeps its text', async ({
  page,
}) => {
  await setSource(page, 'text');
  await editorInput(page).focus();
  await page.keyboard.press('ControlOrMeta+End');
  await page.keyboard.press('ControlOrMeta+k');
  await page.keyboard.press('r');
  await expect(tab(page, 'References')).toHaveAttribute(
    'aria-selected',
    'true'
  );
  await expect(
    page.getByRole('tabpanel', { name: 'References' })
  ).toBeFocused();
  // Again: it closes, and the cursor is back in the text.
  await page.keyboard.press('ControlOrMeta+k');
  await page.keyboard.press('r');
  await expect(page.getByRole('tabpanel', { name: 'References' })).toBeHidden();
  await expect(editorInput(page)).toBeFocused();
  await page.keyboard.type('!r');
  await expect.poll(() => editorValue(page)).toBe('text!r');

  await page.keyboard.press('ControlOrMeta+Alt+v');
  await expect(preview(page)).toBeHidden();
  await page.keyboard.press('ControlOrMeta+Alt+v');
  await expect(preview(page)).toBeVisible();

  await page.keyboard.press('ControlOrMeta+Alt+b');
  await expect(
    assistant(page).getByLabel('Message the assistant')
  ).toBeFocused();
  await page.keyboard.press('ControlOrMeta+Alt+b');
  await expect(assistant(page)).toBeHidden();
  await expect(editorInput(page)).toBeFocused();
});

test('the editor’s own sequences on Ctrl/⌘+K still work', async ({ page }) => {
  await setSource(page, 'text');
  await editorInput(page).focus();
  await page.keyboard.press('ControlOrMeta+k');
  await page.keyboard.press('ControlOrMeta+c');
  await expect.poll(() => editorValue(page)).toBe('% text');
});

test('the shortcuts work from inside the rendered page', async ({ page }) => {
  await page
    .frameLocator('latex-preview iframe')
    .locator('.latex-page p')
    .first()
    .click();
  await page.keyboard.press('ControlOrMeta+b');
  await expect(
    page.getByRole('navigation', { name: 'Documents' })
  ).toBeVisible();
  await page.keyboard.press(LIST);
  await expect(query(page)).toBeFocused();
  await page.keyboard.press('Escape');
  await page
    .frameLocator('latex-preview iframe')
    .locator('.latex-page p')
    .first()
    .click();
  await page.keyboard.press('ControlOrMeta+Alt+v');
  await expect(preview(page)).toBeHidden();
  await expect(editorInput(page)).toBeFocused();
});

test('the places it goes to are there', async ({ page }) => {
  await run(page, 'plugin connect');
  await expect(page.locator('.zotero-plugin-details > summary')).toBeFocused();
  await run(page, 'find papers');
  await expect(
    page.getByRole('form', { name: 'Find papers' }).getByLabel(/question/)
  ).toBeFocused();
  await run(page, 'reference by doi');
  await expect(page.getByLabel('DOI or URL')).toBeFocused();

  await run(page, 'assistant settings');
  await expect(
    assistant(page).getByRole('dialog', { name: 'Assistant settings' })
  ).toBeVisible();
  await page.keyboard.press('Escape');

  await run(page, 'save version');
  await expect(page.locator('.version-list li')).toHaveCount(1);
  await run(page, 'track');
  await expect(
    page.getByRole('button', { name: 'Track changes' })
  ).toHaveAttribute('aria-pressed', 'true');

  await run(page, 'templates');
  await expect(
    page.getByRole('dialog', { name: 'Templates and formats' })
  ).toBeVisible();
  // A dialog keeps the page to itself.
  await page.keyboard.press(LIST);
  await expect(list(page)).toBeHidden();
  await page.keyboard.press('Escape');

  const chooser = page.waitForEvent('filechooser');
  await run(page, 'import tex');
  await chooser;
  for (const [words, name] of [
    ['source tex', /\.tex$/],
    ['download project', /\.zip$/],
    ['back up', /\.zip$/],
  ] as const) {
    const saved = page.waitForEvent('download');
    await run(page, words);
    expect((await saved).suggestedFilename()).toMatch(name);
  }
  await run(page, 'zoom in');
  await expect(page.getByLabel('Zoom level')).not.toHaveValue('auto');
});

test('commands on the selection show while there is one', async ({ page }) => {
  await setSource(page, 'Some words here.');
  await page.keyboard.press(LIST);
  await query(page).fill('selection');
  await expect(list(page).getByRole('option')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await editorInput(page).focus();
  await page.keyboard.press('ControlOrMeta+a');
  await run(page, 'comment selection');
  await expect(page.getByRole('form', { name: 'New comment' })).toBeVisible();
});

test('the last three commands used are at the top, also after a reload', async ({
  page,
}) => {
  const recent = list(page).getByRole('group', { name: 'Recently used' });
  await page.keyboard.press(LIST);
  await expect(list(page).getByRole('option')).not.toHaveCount(0);
  await expect(recent).toHaveCount(0);
  await page.keyboard.press('Escape');

  await run(page, 'zoom in');
  await run(page, 'zoom out');
  await run(page, 'open comments');
  await run(page, 'track changes');
  const three = [/Stop tracking changes/, /Close Comments/, /Zoom out/];
  await page.keyboard.press(LIST);
  await expect(recent.getByRole('option')).toHaveText(three);
  await expect(chosen(page)).toContainText('Stop tracking changes');
  // Moved to the top, not repeated.
  await expect(
    list(page).getByRole('option', { name: /Zoom out/ })
  ).toHaveCount(1);
  // The arrows go on from them into the rest, and a click finds its command.
  for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowDown');
  await expect(chosen(page)).toContainText('Close the side bar');
  // Typing searches them all.
  await query(page).fill('zoom');
  await expect(recent).toHaveCount(0);
  await expect(list(page).getByRole('option')).toHaveCount(2);
  await page.keyboard.press('Escape');

  await page.reload();
  await editorReady(page);
  await page.keyboard.press(LIST);
  await expect(recent.getByRole('option')).toHaveCount(3);
  await recent.getByRole('option', { name: /Comments/ }).click();
  await expect(list(page)).toBeHidden();
  await page.keyboard.press(LIST);
  await expect(recent.getByRole('option').first()).toContainText('Comments');
});
