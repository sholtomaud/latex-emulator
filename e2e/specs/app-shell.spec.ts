import { test, expect } from '@playwright/test';
import { setSource } from '../support/editor.ts';

test.describe('app shell', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/');
  });

  test('shows the editor and preview side by side', async ({ page }) => {
    await expect(page).toHaveTitle('LaTeX Emulator');
    const editor = page.locator('latex-editor');
    const preview = page.locator('latex-preview iframe');
    await expect(editor).toBeVisible();
    await expect(preview).toBeVisible();

    const editorBox = await editor.boundingBox();
    const previewBox = await preview.boundingBox();
    expect(editorBox && previewBox).toBeTruthy();
    expect(previewBox!.x).toBeGreaterThan(editorBox!.x);
  });

  test('the app’s name: a logo in a browser tab, left to the window when installed', async ({
    page,
  }) => {
    const heading = page.getByRole('heading', { level: 1 });
    await expect(heading).toHaveText('LaTeX Emulator');
    const logo = heading.locator('svg');
    await expect(logo).toBeVisible();
    // The name itself is for screen readers: the tab shows it.
    expect((await heading.boundingBox())!.width).toBeLessThan(40);
    await expect(page.locator('document-name .name-text')).toHaveText(
      'A Short Example'
    );

    // Installed (the browser can't be told to pretend).
    await page.addInitScript(() => {
      const real = window.matchMedia.bind(window);
      window.matchMedia = (query) =>
        real(query.includes('display-mode: standalone') ? 'all' : query);
    });
    await page.reload();
    await expect(logo).toBeHidden();
    await expect(heading).toHaveText('LaTeX Emulator');
  });

  test('buttons for the documentation and for reporting an issue', async ({
    page,
  }) => {
    const repo = 'https://github.com/sholtomaud/latex-emulator';
    for (const [name, href] of [
      ['Documentation', `${repo}#readme`],
      ['Report an issue on GitHub', `${repo}/issues`],
    ]) {
      const link = page.getByRole('banner').getByRole('link', { name });
      await expect(link).toHaveAttribute('href', href);
      await expect(link).toHaveAttribute('target', '_blank');
      await expect(link).toHaveAttribute('rel', 'noopener noreferrer');
    }
  });

  test('editor and preview share the width, with or without the explorer', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    const width = async (selector: string) =>
      (await page.locator(selector).boundingBox())!.width;
    await expect(page.locator('latex-editor .monaco-editor')).toBeVisible();
    // Explorer closed: two equal halves.
    expect(
      Math.abs((await width('latex-editor')) - (await width('latex-preview')))
    ).toBeLessThan(4);
    expect(await width('latex-editor')).toBeGreaterThan(600);
    // Explorer open: it takes a sidebar; the halves stay equal and usable.
    await page.getByRole('button', { name: 'Toggle documents' }).click();
    await expect(
      page.getByRole('navigation', { name: 'Documents' })
    ).toBeVisible();
    expect(await width('document-explorer')).toBeGreaterThan(200);
    expect(
      Math.abs((await width('latex-editor')) - (await width('latex-preview')))
    ).toBeLessThan(4);
    expect(await width('latex-editor')).toBeGreaterThan(450);
  });

  test('the preview (and so the PDF) is a standards-mode document', async ({
    page,
  }) => {
    const doc = page.frameLocator('latex-preview iframe');
    await expect(doc.locator('.latex-page p').first()).toBeVisible();
    const frame = (await (await page
      .locator('latex-preview iframe')
      .elementHandle())!.contentFrame())!;
    // Quirks mode drops the line-height strut around inline math, among
    // other differences from how browsers lay out real pages.
    expect(await frame.evaluate(() => document.compatMode)).toBe('CSS1Compat');
  });

  test('renders the sample document body, not the preamble', async ({
    page,
  }) => {
    const doc = page.frameLocator('latex-preview iframe');
    await expect(doc.locator('.latex-page')).toContainText(
      'This document is written in the LaTeX Emulator'
    );
    await expect(doc.locator('.latex-page')).not.toContainText('documentclass');
  });

  test('updates the preview as the user types', async ({ page }) => {
    await setSource(
      page,
      '\\begin{document}\nFirst paragraph.\n\nSecond <b>paragraph</b>.\n\\end{document}'
    );

    const paragraphs = page
      .frameLocator('latex-preview iframe')
      .locator('.latex-page p');
    await expect(paragraphs).toHaveText([
      'First paragraph.',
      'Second <b>paragraph</b>.',
    ]);
    // User text is rendered as text, never parsed as HTML.
    await expect(
      page.frameLocator('latex-preview iframe').locator('.latex-page b')
    ).toHaveCount(0);
  });

  test('scales the page to fit the preview pane', async ({ page }) => {
    await page.setViewportSize({ width: 1200, height: 800 });
    const frame = page.locator('latex-preview iframe');
    const frameWidth = (await frame.boundingBox())!.width;
    const pageRight = await page
      .frameLocator('latex-preview iframe')
      .locator('.latex-page')
      .evaluate((el) => el.getBoundingClientRect().right);
    expect(pageRight).toBeLessThanOrEqual(frameWidth);
  });

  test('every toolbar button, and the Download menu, fits on a phone screen', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const within = async (
      name: string,
      box: { x: number; width: number } | null
    ) => {
      expect(box!.x, name).toBeGreaterThanOrEqual(0);
      expect(box!.x + box!.width, name).toBeLessThanOrEqual(390);
    };
    for (const button of await page
      .getByRole('banner')
      .getByRole('button')
      .all())
      await within(
        (await button.getAttribute('aria-label')) ?? 'button',
        await button.boundingBox()
      );
    const download = page.getByRole('button', {
      name: 'Download',
      exact: true,
    });
    await within('Download', await download.boundingBox());
    await download.click();
    await within(
      'Download menu',
      await page.getByRole('menu', { name: 'Download' }).boundingBox()
    );
  });

  test('stacks the panes on narrow screens', async ({ page }) => {
    await page.setViewportSize({ width: 400, height: 800 });
    const editorBox = await page.locator('latex-editor').boundingBox();
    const previewBox = await page.locator('latex-preview iframe').boundingBox();
    expect(previewBox!.y).toBeGreaterThan(editorBox!.y);
  });
});
