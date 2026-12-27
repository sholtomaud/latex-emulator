import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import fs from 'node:fs';
import { editorInput, editorReady, setSource } from '../support/editor.ts';
import { openView } from '../support/views.ts';

/**
 * Visual regression snapshots. Baselines live in e2e/visual/__screenshots__/
 * and must be generated in the pinned Playwright container:
 *   npm run e2e:visual:update
 */

async function openApp(page: Page, width = 1280, height = 800) {
  await page.setViewportSize({ width, height });
  await page.goto('/');
  await expect(
    page.frameLocator('latex-preview iframe').locator('.latex-page p').first()
  ).toBeVisible();
  await editorReady(page);
  // Monaco tokenizes after first paint; wait for highlighted tokens.
  await expect(
    page
      .locator('latex-editor .view-lines span', { hasText: /^\\section$/ })
      .first()
  ).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
}

/**
 * Opening a side bar resizes the editor, and Monaco shows its vertical
 * scrollbar for about 500ms afterwards. Wait for it to hide, so the
 * snapshot doesn't depend on how fast the machine takes it.
 */
async function scrollbarHidden(page: Page) {
  await expect(
    page
      .locator('latex-editor .monaco-scrollable-element > .scrollbar.vertical')
      .first()
  ).toHaveClass(/\binvisible\b/);
}

test.describe('visual', () => {
  // The storage status quotes the browser's usage, which changes run to
  // run: pin what navigator.storage says so snapshots stay exact.
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      const fixed = {
        estimate: async () => ({ usage: 75_000, quota: 4 * 1024 ** 3 }),
        persisted: async () => false,
        persist: async () => false,
      };
      for (const [name, value] of Object.entries(fixed))
        Object.defineProperty(navigator.storage, name, { value });
    });
  });

  test('app shell, desktop', async ({ page }) => {
    await openApp(page);
    await expect(page).toHaveScreenshot('app-shell-desktop.png');
  });

  test('app shell with the document explorer open', async ({ page }) => {
    await openApp(page);
    await page.getByRole('button', { name: 'Toggle documents' }).click();
    await expect(
      page.getByRole('navigation', { name: 'Documents' })
    ).toBeVisible();
    await page.mouse.move(0, 0); // no hover state
    await scrollbarHidden(page);
    await expect(page).toHaveScreenshot('app-shell-explorer.png');
  });

  test('app shell with the assistant open', async ({ page }) => {
    await openApp(page);
    await page.getByRole('button', { name: 'Assistant', exact: true }).click();
    await expect(
      page.getByRole('complementary', { name: 'Assistant' })
    ).toBeVisible();
    await page.mouse.move(0, 0); // no hover state
    await scrollbarHidden(page);
    await expect(page).toHaveScreenshot('app-shell-assistant.png');
  });

  test('track changes and comments in the margin', async ({ page }) => {
    await openApp(page);
    await setSource(
      page,
      '\\documentclass{article}\n\\begin{document}\nEnergy is the currency of systems.\n\\end{document}\n'
    );
    await page.getByRole('button', { name: 'Track changes' }).click();
    await editorInput(page).focus();
    await page.keyboard.press('ControlOrMeta+Home');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ControlOrMeta+Shift+ArrowRight');
    await page.keyboard.type('Power');
    await page.keyboard.press('End');
    await page.keyboard.press('ControlOrMeta+Shift+ArrowLeft');
    await page.keyboard.press('ControlOrMeta+Shift+ArrowLeft');
    await page.keyboard.press('ControlOrMeta+Alt+m');
    const margin = page.getByRole('complementary', { name: 'Review margin' });
    await margin.getByLabel('Comment', { exact: true }).fill('Which ones?');
    await margin.getByRole('button', { name: 'Comment', exact: true }).click();
    await expect(margin.locator('.margin-thread')).toBeVisible();
    await expect(margin.locator('change-card')).toBeVisible();
    await expect(
      page.frameLocator('latex-preview iframe').locator('.latex-page')
    ).toContainText('Power');
    await page.mouse.move(0, 0); // no hover state
    // Monaco highlights the word just typed for a moment: wait for that to go.
    await expect(
      page.locator('latex-editor [class*="wordHighlight"]')
    ).toHaveCount(0);
    await expect(page.locator('latex-editor')).toHaveScreenshot(
      'review-margin.png'
    );
  });

  test('app shell, mobile', async ({ page }) => {
    await openApp(page, 390, 844);
    await expect(page).toHaveScreenshot('app-shell-mobile.png');
  });

  test('preview page', async ({ page }) => {
    await openApp(page);
    const sheet = page
      .frameLocator('latex-preview iframe')
      .locator('.latex-page');
    await expect(sheet).toHaveScreenshot('preview-page.png');
  });

  test('preview page in print media', async ({ page }) => {
    await openApp(page);
    await page.emulateMedia({ media: 'print' });
    const sheet = page
      .frameLocator('latex-preview iframe')
      .locator('.latex-page');
    await expect(sheet).toHaveScreenshot('preview-page-print.png');
  });

  test('preview page with citations and a bibliography', async ({ page }) => {
    await openApp(page);
    await openView(page, 'References');
    await page
      .getByRole('region', { name: 'Bibliography' })
      .locator('.import-bib-input')
      .setInputFiles('fixtures/natbib-basic/refs.bib');
    await expect(page.getByRole('status')).toContainText('Imported refs.bib');
    await page.getByRole('button', { name: 'Toggle documents' }).click();
    await setSource(
      page,
      fs.readFileSync('fixtures/natbib-basic/input.tex', 'utf8')
    );
    const sheet = page
      .frameLocator('latex-preview iframe')
      .locator('.latex-page');
    await expect(sheet.locator('ul.thebibliography > li')).toHaveCount(3);
    await page.evaluate(() => document.fonts.ready);
    await expect(sheet).toHaveScreenshot('preview-bibliography.png');
  });

  test('preview page with math', async ({ page }) => {
    await openApp(page);
    await setSource(
      page,
      fs.readFileSync('fixtures/math-basic/input.tex', 'utf8')
    );
    const sheet = page
      .frameLocator('latex-preview iframe')
      .locator('.latex-page');
    await expect(sheet.locator('.eqno')).toHaveText(['(1)', '(2)', '(3)']);
    await page.evaluate(() => document.fonts.ready);
    await expect(sheet).toHaveScreenshot('preview-math.png');
  });

  test('preview page with tables', async ({ page }) => {
    await openApp(page);
    await setSource(
      page,
      fs.readFileSync('fixtures/table-basic/input.tex', 'utf8')
    );
    const sheet = page
      .frameLocator('latex-preview iframe')
      .locator('.latex-page');
    await expect(sheet.locator('.caption-label')).toHaveText([
      'Table\u00a01: ',
      'Table\u00a02: ',
    ]);
    await page.evaluate(() => document.fonts.ready);
    await expect(sheet).toHaveScreenshot('preview-tables.png');
  });

  test('preview page with elsarticle', async ({ page }) => {
    await openApp(page);
    const toggle = page.getByRole('button', { name: 'Toggle documents' });
    await openView(page, 'References');
    await page
      .locator('document-explorer .import-bib-input')
      .setInputFiles('fixtures/elsarticle-basic/refs.bib');
    await expect(page.getByRole('status')).toContainText('Imported');
    await toggle.click();
    await setSource(
      page,
      fs.readFileSync('fixtures/elsarticle-basic/input.tex', 'utf8')
    );
    const sheet = page
      .frameLocator('latex-preview iframe')
      .locator('.latex-page');
    await expect(sheet.locator('.thebibliography li')).toHaveCount(1);
    await page.evaluate(() => document.fonts.ready);
    await expect(sheet).toHaveScreenshot('preview-elsarticle.png');
  });

  test('preview page with listings', async ({ page }) => {
    await openApp(page);
    await setSource(
      page,
      fs.readFileSync('fixtures/listings-basic/input.tex', 'utf8')
    );
    const sheet = page
      .frameLocator('latex-preview iframe')
      .locator('.latex-page');
    await expect(sheet.locator('.lst-line')).toHaveCount(7);
    await page.evaluate(() => document.fonts.ready);
    await expect(sheet).toHaveScreenshot('preview-listings.png');
  });

  test('preview page with figures', async ({ page }) => {
    await openApp(page);
    const toggle = page.getByRole('button', { name: 'Toggle documents' });
    await toggle.click();
    await page
      .locator('image-panel .add-image-input')
      .setInputFiles([
        'fixtures/figure-basic/images/plot.png',
        'fixtures/figure-basic/images/bars.jpg',
      ]);
    await expect(page.locator('image-panel .image-item')).toHaveCount(2);
    await toggle.click();
    await setSource(
      page,
      fs.readFileSync('fixtures/figure-basic/input.tex', 'utf8')
    );
    const sheet = page
      .frameLocator('latex-preview iframe')
      .locator('.latex-page');
    const images = sheet.locator('img.graphic');
    await expect(images).toHaveCount(2);
    for (const img of await images.all())
      await expect
        .poll(() =>
          img.evaluate(
            (el: HTMLImageElement) => el.complete && el.naturalWidth > 0
          )
        )
        .toBe(true);
    await page.evaluate(() => document.fonts.ready);
    await expect(sheet).toHaveScreenshot('preview-figures.png');
  });
});
