import { readFile } from 'node:fs/promises';
import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import { imageInfo, naturalSizeBp } from '../../src/images/header.ts';
import { unzip } from '../../src/util/zip.ts';

/**
 * A host that supplies its own diagram and chart (ADR 0033), in the example
 * host page: what GSSK Studio does with a model's diagram and its runs.
 */
const preview = (page: Page) =>
  page.frameLocator('latex-workbench iframe').locator('.latex-page');
const figure = (page: Page, name: string) =>
  preview(page).locator(`img[alt="figures/${name}.svg"]`);
const value = (page: Page) =>
  page.evaluate(() => document.querySelector('latex-workbench')!.value);

test.beforeEach(async ({ page }) => {
  await page.goto('example-host.html');
  await expect(page.locator('latex-workbench .monaco-editor')).toBeVisible();
  await expect(preview(page).locator('header.maketitle')).toBeVisible();
});

test('the page loads with no errors under its strict CSP', async ({ page }) => {
  const problems: string[] = [];
  page.on('pageerror', (err) => problems.push(err.message));
  page.on('console', (msg) => {
    if (msg.type() === 'error') problems.push(msg.text());
  });
  await page.reload();
  await page.getByRole('button', { name: 'Insert the chart' }).click();
  await expect(figure(page, 'levels')).toBeVisible();
  expect(problems).toEqual([]);
});

test('a host’s figure goes in as a standard float and is drawn', async ({
  page,
}) => {
  await page.getByRole('button', { name: 'Insert the diagram' }).click();
  const img = figure(page, 'diagram');
  await expect(img).toBeVisible();
  // Really drawn: an image that failed to load has no natural width.
  await expect
    .poll(() => img.evaluate((el: HTMLImageElement) => el.naturalWidth))
    .toBe(480);
  await expect(preview(page)).toContainText('Figure 1: The model: rain');
  expect(await value(page)).toContain(
    '\\includegraphics[width=\\linewidth]{figures/diagram}'
  );
  await expect(page.getByRole('status')).toHaveText('1 figure in the paper');

  await expect(page.locator('.squiggly-warning, .squiggly-error')).toHaveCount(
    0
  );

  // One undo takes it out again.
  await page.keyboard.press('ControlOrMeta+z');
  await expect(img).toHaveCount(0);
});

test('a changed run redraws its chart in the paper', async ({ page }) => {
  await page.getByRole('button', { name: 'Insert the chart' }).click();
  const img = figure(page, 'levels');
  await expect(img).toBeVisible();
  const before = await img.getAttribute('src');
  await page.getByLabel('Inflow').fill('9');
  await expect(img).not.toHaveAttribute('src', before!);
  await expect
    .poll(() => img.evaluate((el: HTMLImageElement) => el.naturalWidth))
    .toBe(480);
});

test('typing \\includegraphics{ offers the host’s figures', async ({
  page,
}) => {
  await page.evaluate(() => {
    document.querySelector('latex-workbench')!.value =
      '\\documentclass{article}\n\\usepackage{graphicx}\n\\begin{document}\n\n\\end{document}\n';
  });
  // Monaco closes a brace only once the lines above have been read for
  // highlighting, which it does in idle time after a new text.
  const lines = page.locator('.view-line');
  await expect(lines).toHaveCount(6);
  await expect(
    lines
      .filter({ hasText: '\\end{document}' })
      .locator('span[class^="mtk"]')
      .nth(1)
  ).toBeVisible();
  await page.getByRole('textbox', { name: 'LaTeX source' }).focus();
  await page.keyboard.press('ControlOrMeta+Home');
  for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowDown');
  await page.keyboard.type('\\includegraphics{');
  const options = page.locator('.suggest-widget .monaco-list-row');
  await expect(options).toHaveCount(2);
  await page.keyboard.type('wat'); // by its title
  await expect(options).toHaveCount(1);
  await page.keyboard.press('Enter');
  await expect
    .poll(() => value(page))
    .toContain('\n\\includegraphics{figures/levels}\n');
  await expect(figure(page, 'levels')).toBeVisible();
});

test('double-clicking a figure tells the host which one', async ({ page }) => {
  await page.getByRole('button', { name: 'Insert the chart' }).click();
  await figure(page, 'levels').dblclick();
  await expect(page.getByRole('status')).toHaveText('Open figures/levels.svg');
});

test('a figure the host hasn’t supplied is reported to it', async ({
  page,
}) => {
  const missing = await page.evaluate(async () => {
    const el = document.querySelector('latex-workbench')!;
    const heard = new Promise<string[]>((resolve) =>
      el.addEventListener('latex-rendered', (e) => {
        if (e.detail.missingFigures.length) resolve(e.detail.missingFigures);
      })
    );
    el.value =
      '\\documentclass{article}\\begin{document}\\includegraphics{figures/run-9}\\end{document}';
    return heard;
  });
  expect(missing).toEqual(['figures/run-9']);
});

test('the project has a PNG pdflatex sets at the SVG’s size', async ({
  page,
}) => {
  await page.getByRole('button', { name: 'Insert the chart' }).click();
  await expect(figure(page, 'levels')).toBeVisible();
  const downloading = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download project' }).click();
  const path = await (await downloading).path();
  const files = await unzip(new Uint8Array(await readFile(path)));
  expect(files.map((f) => f.path).sort()).toEqual([
    'paper/figures/levels.png',
    'paper/figures/levels.svg',
    'paper/main.tex',
  ]);
  const info = imageInfo(files.find((f) => f.path.endsWith('.png'))!.bytes)!;
  expect(info).toMatchObject({ widthPx: 1500, heightPx: 875, dpiX: 300 });
  expect(naturalSizeBp(info)).toEqual({ width: 360, height: 210 });
});

test('the workbench keeps its text and figures when put back', async ({
  page,
}) => {
  await page.getByRole('button', { name: 'Insert the chart' }).click();
  await expect(figure(page, 'levels')).toBeVisible();
  const before = await value(page);
  await page.evaluate(async () => {
    const el = document.querySelector('latex-workbench')!;
    el.remove();
    await new Promise((resolve) => setTimeout(resolve, 50));
    document.body.append(el);
  });
  await expect(figure(page, 'levels')).toBeVisible();
  await expect(page.locator('latex-workbench .monaco-editor')).toBeVisible();
  expect(await value(page)).toBe(before);
  await page.getByRole('button', { name: 'Insert the diagram' }).click();
  await figure(page, 'diagram').dblclick();
  await expect(page.getByRole('status')).toHaveText('Open figures/diagram.svg');
});
