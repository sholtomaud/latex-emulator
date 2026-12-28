import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import fs from 'node:fs';
import { editorReady, setSource } from '../support/editor.ts';
import { chooseDownload } from '../support/download.ts';

/**
 * Accessible output (ADR 0046): what the preview and its PDF tell assistive
 * technology, the checks, and the web page.
 */

const SOURCE = [
  '\\documentclass{article}',
  '\\usepackage{graphicx,booktabs}',
  '\\title{Rising seas}',
  '\\author{A. Author}',
  '\\begin{document}',
  '\\maketitle',
  '\\section{Results}',
  'Energy is $E=mc^2$.\\footnote{Roughly.}',
  '\\begin{figure}[h]',
  '\\includegraphics[width=2in,alt={Levels rise from 1990 to 2020}]{plot}',
  '\\caption{Levels}',
  '\\end{figure}',
  '\\begin{table}[h]',
  '\\begin{tabular}{lr}',
  '\\toprule Site & Level\\\\ \\midrule',
  'North & 12\\\\ \\bottomrule',
  '\\end{tabular}',
  '\\end{table}',
  '\\end{document}',
].join('\n');

const preview = (page: Page) => page.frameLocator('latex-preview iframe');
const dialog = (page: Page) =>
  page.getByRole('dialog', { name: 'Accessible web page' });
const openReport = (page: Page) =>
  chooseDownload(page, 'Accessible web page (.html)');

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await editorReady(page);
  await page.getByRole('button', { name: 'Toggle documents' }).click();
  await page
    .locator('image-panel .add-image-input')
    .setInputFiles('fixtures/figure-basic/images/plot.png');
  await expect(page.locator('image-panel .image-item')).toHaveCount(1);
});

test('the preview has roles, and formulas have words while printing', async ({
  page,
}) => {
  await setSource(page, SOURCE);
  const doc = preview(page);
  await expect(
    doc.getByRole('heading', { name: 'Rising seas', level: 1 })
  ).toBeVisible();
  await expect(doc.getByRole('columnheader')).toHaveText(['Site', 'Level']);
  await expect(
    doc.getByRole('img', { name: 'Levels rise from 1990 to 2020' })
  ).toBeVisible();

  // On screen a formula is MathML to explore; a PDF can only hold words.
  const formula = doc.locator('math').first();
  await expect(formula).not.toHaveAttribute('role');
  const fire = (type: string) =>
    formula.evaluate((el, t) => {
      el.ownerDocument.defaultView!.dispatchEvent(new Event(t));
    }, type);
  await fire('beforeprint');
  await expect(formula).toHaveAttribute('role', 'img');
  await expect(formula).toHaveAttribute('aria-label', 'E = m c^2');
  await fire('afterprint');
  await expect(formula).not.toHaveAttribute('role');
  await expect(formula).not.toHaveAttribute('aria-label');
});

test('the web page holds the document, and works on its own', async ({
  page,
  context,
}) => {
  await setSource(page, SOURCE);
  await openReport(page);
  await expect(dialog(page).getByRole('status')).toHaveText(
    'Nothing to fix was found.'
  );
  const downloadPromise = page.waitForEvent('download');
  await dialog(page).getByRole('button', { name: 'Download web page' }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toBe('a-short-example.html');
  await expect(dialog(page)).toBeHidden();

  const saved = await context.newPage();
  const errors: string[] = [];
  saved.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await saved.setContent(fs.readFileSync((await download.path())!, 'utf8'));
  await expect(saved).toHaveTitle('Rising seas');
  await expect(
    saved.getByRole('heading', { name: 'Results', level: 2 })
  ).toBeVisible();
  await expect(saved.getByRole('columnheader')).toHaveText(['Site', 'Level']);
  const image = saved.getByRole('img', { name: /Levels rise/ });
  await expect
    .poll(() => image.evaluate((el: HTMLImageElement) => el.naturalWidth))
    .toBeGreaterThan(0);
  await expect(saved.locator('math msup')).toHaveCount(1);
  await expect(
    saved.getByRole('link', { name: 'Footnote 1', exact: true })
  ).toHaveAttribute('href', '#note-1');
  // No sideways scrolling on a phone.
  await saved.setViewportSize({ width: 320, height: 640 });
  expect(
    await saved.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth
    )
  ).toBe(true);
  expect(errors).toEqual([]);
});

test('what to fix is listed, and Show goes there', async ({ page }) => {
  await setSource(
    page,
    SOURCE.replace(',alt={Levels rise from 1990 to 2020}', '').replace(
      '\\midrule',
      ''
    )
  );
  await openReport(page);
  await expect(dialog(page).getByRole('status')).toHaveText(
    '2 things to fix first.'
  );
  const findings = dialog(page)
    .getByRole('list', { name: 'Findings' })
    .getByRole('listitem');
  await expect(findings.nth(0)).toContainText('“plot.png” has no description');
  await expect(findings.nth(1)).toContainText('no header row');
  await findings.nth(0).getByRole('button', { name: 'Show' }).click();
  await expect(dialog(page)).toBeHidden();
  await expect(
    page.locator('latex-editor .monaco-editor.focused')
  ).toBeVisible();
});

test('a colour too pale for its background is reported', async ({ page }) => {
  const bytes = await page.evaluate(async () => {
    const canvas = new OffscreenCanvas(200, 100);
    const c = canvas.getContext('2d')!;
    c.fillStyle = '#fff';
    c.fillRect(0, 0, 200, 100);
    c.fillStyle = '#ffe600';
    c.fillRect(20, 20, 40, 60);
    c.fillStyle = '#0000a0';
    c.fillRect(100, 20, 40, 60);
    const blob = await canvas.convertToBlob({ type: 'image/png' });
    return [...new Uint8Array(await blob.arrayBuffer())];
  });
  await page.locator('image-panel .add-image-input').setInputFiles({
    name: 'pale.png',
    mimeType: 'image/png',
    buffer: Buffer.from(bytes),
  });
  await expect(page.locator('image-panel .image-item')).toHaveCount(2);
  await setSource(page, SOURCE.replace(']{plot}', ']{pale}'));
  await openReport(page);
  await expect(
    dialog(page).getByRole('list', { name: 'Findings' })
  ).toContainText('#ffe600 on #ffffff (1.2:1)');
});
