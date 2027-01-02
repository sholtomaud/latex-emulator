import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import { editorReady, setSource } from '../support/editor.ts';

/** The preview in a window of its own, for a second screen (#306). */

const openButton = (page: Page) =>
  page.getByRole('button', { name: 'Open the preview in its own window' });
const toggle = (page: Page) =>
  page.getByRole('button', { name: 'Toggle preview' });
const sheet = (page: Page) =>
  page.frameLocator('latex-preview iframe').locator('.latex-page');
const editorWidth = async (page: Page) =>
  (await page.locator('.pane-editor').boundingBox())!.width;

const LONG = `\\documentclass{article}
\\begin{document}
\\section{Stores}
${Array.from({ length: 60 }, (_, i) => `Paragraph ${i} fills the cistern.`).join('\n\n')}
\\end{document}
`;

async function start(page: Page) {
  const problems: string[] = [];
  page.on('pageerror', (e) => problems.push(e.message));
  page.on('console', (m) => m.type() === 'error' && problems.push(m.text()));
  await page.goto('/');
  await setSource(page, LONG);
  await expect(sheet(page)).toContainText('Paragraph 59');
  return problems;
}

async function popOut(page: Page) {
  const opened = page.waitForEvent('popup');
  await openButton(page).click();
  const popup = await opened;
  await expect(sheet(popup)).toContainText('Paragraph 59');
  return popup;
}

test('it follows the text, with its own zoom, and comes back when closed', async ({
  page,
}) => {
  const problems = await start(page);
  await page.getByLabel('Zoom level').selectOption('0.5');
  const beside = await editorWidth(page);
  const popup = await popOut(page);
  popup.on('pageerror', (e) => problems.push(e.message));

  await expect(popup).toHaveTitle(/\(preview\)$/);
  await expect(page.locator('latex-preview')).toHaveCount(0);
  await expect(toggle(page)).toHaveAttribute('aria-expanded', 'false');
  expect(await editorWidth(page)).toBeGreaterThan(beside + 200);
  // Dressed as the app is.
  const look = (p: Page) =>
    p.evaluate(() => {
      const { fontFamily } = getComputedStyle(document.body);
      const bar = document.querySelector('.zoom-bar, .toolbar')!;
      return [fontFamily, getComputedStyle(bar).backgroundColor];
    });
  expect(await look(popup)).toEqual(await look(page));

  // A zoom of its own, which fits the window as it is resized.
  const zoom = popup.getByLabel('Zoom level');
  await expect(zoom).toHaveValue('auto');
  await popup.setViewportSize({ width: 500, height: 600 });
  await expect(zoom.locator('option:checked')).toHaveText('Automatic (55%)');
  await zoom.selectOption('1.25');

  await setSource(page, LONG.replace('{Stores}', '{Flows}'));
  await expect(sheet(popup).locator('h2')).toContainText('Flows');

  await popup.close();
  await expect(sheet(page).locator('h2')).toContainText('Flows');
  await expect(page.getByLabel('Zoom level')).toHaveValue('0.5');
  await expect(toggle(page)).toHaveAttribute('aria-expanded', 'true');
  expect(await editorWidth(page)).toBeCloseTo(beside, 0);
  // Still live, and the window's zoom is remembered apart.
  await setSource(page, LONG.replace('{Stores}', '{Sums}'));
  await expect(sheet(page).locator('h2')).toContainText('Sums');
  const again = await popOut(page);
  await expect(again.getByLabel('Zoom level')).toHaveValue('1.25');
  expect(problems).toEqual([]);
});

test('scrolling stays locked, and the app’s shortcuts work there', async ({
  page,
}) => {
  await start(page);
  await page.keyboard.press('ControlOrMeta+Home');
  const top = page.locator('.view-line', { hasText: /Paragraph.0\b/ });
  await expect(top).toBeVisible();
  const popup = await popOut(page);
  await popup.getByRole('button', { name: 'Lock scrolling' }).click();
  await popup.evaluate(() =>
    document
      .querySelector<HTMLIFrameElement>('latex-preview iframe')!
      .contentWindow!.scrollTo({ top: 900, behavior: 'instant' })
  );
  await expect(top).toHaveCount(0);

  await sheet(popup).locator('p').nth(30).click();
  await popup.keyboard.press('ControlOrMeta+b');
  await expect(page.locator('document-explorer')).toBeVisible();

  // Print is the window's own: the page alone, as from the pane.
  await popup.evaluate(() => {
    const win = document.querySelector<HTMLIFrameElement>(
      'latex-preview iframe'
    )!.contentWindow!;
    win.print = () => (document.body.dataset.printed = win.document.title);
  });
  await page.keyboard.press('ControlOrMeta+p');
  await expect(popup.locator('body')).toHaveAttribute('data-printed', /./);

  // The preview's shortcut brings it back, and its window closes.
  const closed = popup.waitForEvent('close');
  await toggle(page).click();
  await closed;
  await expect(sheet(page)).toContainText('Paragraph 59');
});

test('comments beside the page go with it', async ({ page }) => {
  await start(page);
  await page.keyboard.press('ControlOrMeta+Home');
  await page
    .locator('.view-line', { hasText: /Paragraph.2\b/ })
    .dblclick({ position: { x: 20, y: 8 } });
  await page.keyboard.press('ControlOrMeta+Alt+m');
  await page.keyboard.type('Which cistern?');
  await page.keyboard.press('ControlOrMeta+Enter');
  const popup = await popOut(page);
  await popup.getByRole('button', { name: 'Show marks on the page' }).click();
  await popup.setViewportSize({ width: 1000, height: 700 });
  const card = popup.getByLabel(/^Comment on/);
  await expect(card).toContainText('Which cistern?');
  await card.getByRole('textbox').fill('The upper one.');
  await card.getByRole('textbox').press('ControlOrMeta+Enter');
  await expect(card).toContainText('The upper one.');
  await popup.close();
  await expect(sheet(page)).toContainText('Paragraph 59');
});

test('a blocked window says so, and the app closing closes it', async ({
  page,
}) => {
  await start(page);
  await page.evaluate(() => {
    const { open } = window;
    window.open = () => {
      window.open = open;
      return null;
    };
  });
  await openButton(page).click();
  await expect(page.getByText(/blocked the preview’s window/)).toBeVisible();
  await expect(sheet(page)).toBeVisible();
  const popup = await popOut(page);
  const closed = popup.waitForEvent('close');
  await page.reload();
  await closed;
  await editorReady(page);
  await expect(sheet(page)).toContainText('Paragraph 59');
});
