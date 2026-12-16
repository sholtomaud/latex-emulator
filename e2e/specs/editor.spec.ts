import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import { editorReady, setSource } from '../support/editor.ts';

const editorValue = (page: Page) =>
  page.evaluate(
    () =>
      (document.querySelector('latex-editor') as unknown as { value: string })
        .value
  );

test.describe('Monaco editor', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/');
    await editorReady(page);
  });

  test('loads the document with LaTeX syntax highlighting', async ({
    page,
  }) => {
    const lines = page.locator('latex-editor .view-lines');
    await expect(lines).toContainText('\\documentclass[11pt,a4paper]{article}');
    const command = lines.locator('span', { hasText: /^\\section$/ }).first();
    // Monaco renders spaces as no-break spaces and only draws visible lines.
    const prose = lines
      .locator('span', { hasText: /This\sdocument\sis/ })
      .first();
    await expect(command).toBeVisible();
    const color = (l: typeof command) =>
      l.evaluate((el) => getComputedStyle(el).color);
    // Monaco paints text first and tokenizes a moment later.
    await expect
      .poll(async () => (await color(command)) !== (await color(prose)))
      .toBe(true);
  });

  test('an unclosed environment is marked as an error with the parser message', async ({
    page,
  }) => {
    await setSource(page, 'Intro\n\\begin{center}\ntext');
    const squiggle = page.locator('latex-editor .squiggly-error');
    await expect(squiggle).toHaveCount(1);
    await squiggle.hover({ force: true });
    await expect(
      page.locator('.monaco-hover', {
        hasText: '\\begin{center} is never closed.',
      })
    ).toBeVisible();
  });

  test('unknown commands are marked as warnings', async ({ page }) => {
    await setSource(page, 'A \\frobnicate{x} b');
    await expect(page.locator('latex-editor .squiggly-warning')).toHaveCount(1);
  });

  test('lint findings from the language worker show as markers with a quick fix', async ({
    page,
  }) => {
    await setSource(page, 'See Figure \\ref{fig}.');
    const squiggle = page.locator('latex-editor .squiggly-info');
    await expect(squiggle).toHaveCount(1);
    await page
      .locator('latex-editor .view-lines span', { hasText: 'Figure' })
      .first()
      .click();
    await page.keyboard.press('Home');
    for (let i = 0; i < 'See Figure'.length; i++)
      await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ControlOrMeta+.');
    await page
      .locator('.action-widget, .context-view')
      .getByText('Replace the space with ~')
      .click();
    await expect.poll(() => editorValue(page)).toBe('See Figure~\\ref{fig}.');
    await expect(squiggle).toHaveCount(0);
  });

  test('lint and parser markers show together', async ({ page }) => {
    await setSource(page, 'Wait... \\frobnicate{x}');
    await expect(page.locator('latex-editor .squiggly-info')).toHaveCount(1);
    await expect(page.locator('latex-editor .squiggly-warning')).toHaveCount(1);
  });

  test('a misspelt word is marked, with corrections as quick fixes', async ({
    page,
  }) => {
    await setSource(page, 'We recieve the colour and color of it.');
    const squiggle = page.locator('latex-editor .squiggly-info');
    // The dictionary loads in the worker after the first analysis.
    await expect(squiggle).toHaveCount(1);
    await squiggle.hover({ force: true });
    await expect(
      page.locator('.monaco-hover', {
        hasText: '“recieve” is not in the dictionary.',
      })
    ).toBeVisible();
    await page
      .locator('latex-editor .view-lines span', { hasText: 'recieve' })
      .first()
      .click();
    await page.keyboard.press('ControlOrMeta+.');
    await page
      .locator('.action-widget, .context-view')
      .getByText('Change to “receive”')
      .click();
    await expect
      .poll(() => editorValue(page))
      .toBe('We receive the colour and color of it.');
    await expect(squiggle).toHaveCount(0);
  });

  test('newcomer errors explain themselves and fix in one click (#89)', async ({
    page,
  }) => {
    await setSource(page, 'Smith & Jones, where x_1 is small.');
    await expect(page.locator('latex-editor .squiggly-error')).toHaveCount(2);
    await page
      .locator('latex-editor .view-lines span', { hasText: 'x_1' })
      .first()
      .click();
    // Inside "x_1": its two fixes, maths first.
    await page.keyboard.press('ControlOrMeta+.');
    await page
      .locator('.action-widget, .context-view')
      .getByText('Put “x_1” in maths: $x_1$')
      .click();
    await expect
      .poll(() => editorValue(page))
      .toBe('Smith & Jones, where $x_1$ is small.');
    await expect(page.locator('latex-editor .squiggly-error')).toHaveCount(1);
    await page.locator('latex-editor .squiggly-error').hover({ force: true });
    await expect(
      page.locator('.monaco-hover', {
        hasText: 'separates table columns',
      })
    ).toBeVisible();
  });

  test('a missing \\usepackage is added by its quick fix (#89)', async ({
    page,
  }) => {
    await setSource(
      page,
      '\\documentclass{article}\n\\begin{document}\n\\includegraphics{plot}\n\\end{document}'
    );
    const squiggle = page.locator('latex-editor .squiggly-warning');
    await expect(squiggle).toHaveCount(1);
    await page
      .locator('latex-editor .view-lines span', { hasText: 'includegraphics' })
      .first()
      .click();
    await page.keyboard.press('ControlOrMeta+.');
    await page
      .locator('.action-widget, .context-view')
      .getByText('Add \\usepackage{graphicx}')
      .click();
    await expect
      .poll(() => editorValue(page))
      .toBe(
        '\\documentclass{article}\n\\usepackage{graphicx}\n\\begin{document}\n\\includegraphics{plot}\n\\end{document}'
      );
  });

  test('fixing the error clears the marker', async ({ page }) => {
    await setSource(page, '\\begin{center}\ntext');
    await expect(page.locator('latex-editor .squiggly-error')).toHaveCount(1);
    await setSource(page, '\\begin{center}\ntext\n\\end{center}');
    await expect(page.locator('latex-editor .squiggly-error')).toHaveCount(0);
  });

  test('edits reach the preview', async ({ page }) => {
    await setSource(page, '\\section{Typed}\nHello.');
    const headings = page
      .frameLocator('latex-preview iframe')
      .getByRole('heading', { level: 2 });
    await expect(headings).toHaveCount(1);
    await expect(headings).toHaveText('1Typed');
  });
});
