import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import { editorInput, selectWord, setSource } from '../support/editor.ts';

/** The counts under the editor (#230). */

const footer = (page: Page) =>
  page.getByRole('group', { name: 'Document counts' });

const DOC = `\\documentclass{article}
\\begin{document}
\\section{Energy}
Power \\emph{drives} systems \\label{a}.
\\begin{equation}
E = mc^2
\\end{equation}
\\end{document}
`;

test('it counts the document, and follows typing and the cursor', async ({
  page,
}) => {
  await page.goto('/');
  await setSource(page, DOC);
  await expect(footer(page)).toContainText('4 words');
  await expect(footer(page)).toContainText('1 section');
  await expect(footer(page)).toContainText('1 equation');
  await expect(footer(page)).not.toContainText('figure');

  await editorInput(page).focus();
  await page.keyboard.press('ControlOrMeta+Home');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await expect(footer(page)).toContainText('Ln 4, Col 1');
  await page.keyboard.type('Now ');
  await expect(footer(page)).toContainText('5 words');
  await expect(footer(page)).toContainText('Ln 4, Col 5');
});

test('selected text has its own count, until nothing is selected', async ({
  page,
}) => {
  await page.goto('/');
  await setSource(page, DOC);
  await selectWord(page, 'systems');
  await expect(footer(page)).toContainText('1 of 4 words');
  await page.keyboard.press('ArrowRight');
  await expect(footer(page)).toContainText(/(?<!of )4 words/);
});

test('errors and warnings are counted, and go when they are put right', async ({
  page,
}) => {
  await page.goto('/');
  await setSource(page, 'An \\emph{open brace.');
  await expect(footer(page)).toContainText('1 error');
  await setSource(page, 'An \\emph{open} brace.');
  await expect(footer(page)).not.toContainText('error');
});

test('on a phone it stays on one line, under the text', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await setSource(page, DOC);
  await expect(footer(page)).toContainText('4 words');
  const bar = (await footer(page).boundingBox())!;
  const text = (await page.locator('latex-editor').boundingBox())!;
  const pane = (await page.locator('.pane-editor').boundingBox())!;
  expect(bar.height).toBeLessThanOrEqual(28);
  expect(bar.y).toBeGreaterThanOrEqual(text.y + text.height - 1);
  expect(bar.y + bar.height).toBeLessThanOrEqual(pane.y + pane.height + 1);
  expect(bar.x + bar.width).toBeLessThanOrEqual(391);
});
