import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import { editorInput, editorReady, setSource } from '../support/editor.ts';

/**
 * The popup while typing (#128): commands, environments and labels, and
 * never a list of the document's own words in prose.
 */

const editorValue = (page: Page) =>
  page.evaluate(
    () =>
      (document.querySelector('latex-editor') as unknown as { value: string })
        .value
  );
const rows = (page: Page) =>
  page.locator('latex-editor .suggest-widget.visible .monaco-list-row');

async function typeAtEnd(page: Page, text: string, typed: string) {
  await setSource(page, text);
  await editorInput(page).focus();
  await page.keyboard.press('ControlOrMeta+End');
  await page.keyboard.type(typed, { delay: 40 });
}

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await editorReady(page);
});

test('typing prose opens no popup', async ({ page }) => {
  await setSource(page, 'Energy systems transform energy.\n\n');
  await editorInput(page).focus();
  await page.keyboard.press('ControlOrMeta+End');
  for (const c of 'The tran') {
    await page.keyboard.type(c);
    // Long enough for the popup to have opened.
    await page.waitForTimeout(150);
    await expect(rows(page)).toHaveCount(0);
  }
});

test('a command is offered from its backslash until chosen, with its braces', async ({
  page,
}) => {
  await typeAtEnd(page, '', '\\');
  await expect(rows(page).first()).toBeVisible();
  for (const c of 'sect') {
    await page.keyboard.type(c);
    await expect(rows(page).first()).toBeVisible();
  }
  await expect(rows(page).first()).toContainText('\\section');
  await page.keyboard.press('Enter');
  await expect.poll(() => editorValue(page)).toBe('\\section{}');
  await page.keyboard.type('Methods');
  await expect.poll(() => editorValue(page)).toBe('\\section{Methods}');
});

test('choosing \\citep lists the citation keys', async ({ page }) => {
  await typeAtEnd(page, '', '\\citep');
  await expect(rows(page).first()).toContainText('\\citep');
  await page.keyboard.press('Enter');
  await expect(
    rows(page).filter({ hasText: 'knuth_texbook_1984' })
  ).toBeVisible();
});

test('Enter after a finished command is a new line', async ({ page }) => {
  await typeAtEnd(page, '', '\\maketitle');
  await expect(rows(page).first()).toContainText('\\maketitle');
  await page.keyboard.press('Enter');
  await expect.poll(() => editorValue(page)).toBe('\\maketitle\n');
});

test('\\begin{ offers environments and writes the \\end', async ({ page }) => {
  await typeAtEnd(page, '', '\\begin{itemi');
  await expect(rows(page).first()).toContainText('itemize');
  await page.keyboard.press('Enter');
  await expect
    .poll(() => editorValue(page))
    .toBe('\\begin{itemize}\n  \n\\end{itemize}');
});

test('\\ref{ offers the document’s labels, colon and all', async ({ page }) => {
  await typeAtEnd(page, '\\section{A}\\label{sec:alpha}\n', '\\ref{');
  await expect(rows(page)).toHaveCount(1);
  for (const c of 'sec:al') {
    await page.keyboard.type(c);
    await page.waitForTimeout(100);
    await expect(rows(page).first()).toContainText('sec:alpha');
  }
  await page.keyboard.press('Enter');
  await expect
    .poll(() => editorValue(page))
    .toBe('\\section{A}\\label{sec:alpha}\n\\ref{sec:alpha}');
});
