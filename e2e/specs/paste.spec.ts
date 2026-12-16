import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import { editorReady, setSource } from '../support/editor.ts';

/**
 * Paste anything in (ADR 0030, #88): rich text from Word or Google Docs and
 * Markdown from a chatbot arrive as LaTeX; one undo gives the plain text.
 */

const editorValue = (page: Page) =>
  page.evaluate(
    () =>
      (document.querySelector('latex-editor') as unknown as { value: string })
        .value
  );

/** A paste event like the browser's, with these clipboard types. */
async function paste(page: Page, data: Record<string, string>) {
  await page.evaluate((data) => {
    const dt = new DataTransfer();
    for (const [type, value] of Object.entries(data)) dt.setData(type, value);
    const target = document.activeElement ?? document.body;
    target.dispatchEvent(
      new ClipboardEvent('paste', {
        clipboardData: dt,
        bubbles: true,
        cancelable: true,
      })
    );
  }, data);
}

async function emptyEditor(page: Page) {
  await setSource(page, '');
  await page.locator('latex-editor .view-lines').click();
}

test.describe('paste as LaTeX', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/');
    await editorReady(page);
  });

  test('Google Docs rich text becomes LaTeX, and undo gives the plain text', async ({
    page,
  }) => {
    await emptyEditor(page);
    await paste(page, {
      'text/plain': 'Results\nWe found 50% more.',
      'text/html':
        '<meta charset="utf-8"><b style="font-weight:normal;" id="docs-internal-guid-1"><h2><span style="font-weight:700">Results</span></h2><p><span>We found </span><span style="font-style:italic">50% more</span><span>.</span></p></b>',
    });
    await expect
      .poll(() => editorValue(page))
      .toBe('\\section{Results}\n\nWe found \\emph{50\\% more}.');
    await expect(
      page
        .getByRole('status')
        .filter({ hasText: 'Pasted from Google Docs as LaTeX' })
    ).toBeVisible();

    await page.keyboard.press('ControlOrMeta+z');
    await expect
      .poll(() => editorValue(page))
      .toBe('Results\nWe found 50% more.');
  });

  test('a chatbot’s Markdown answer becomes LaTeX', async ({ page }) => {
    await emptyEditor(page);
    await paste(page, {
      'text/plain':
        '## Steps\n\n1. Compute **the mean** \\(\\mu\\)\n2. Report it',
    });
    await expect
      .poll(() => editorValue(page))
      .toBe(
        '\\section{Steps}\n\n\\begin{enumerate}\n  \\item Compute \\textbf{the mean} \\(\\mu\\)\n  \\item Report it\n\\end{enumerate}'
      );
    await expect(
      page
        .frameLocator('latex-preview iframe')
        .getByRole('heading', { name: 'Steps' })
    ).toBeVisible();
  });
});
