import { test, expect } from '@playwright/test';
import { setSource } from '../support/editor.ts';

/**
 * Listings' language data is its own chunk, loaded when a document first
 * uses it. A slow load must not bring back the text that asked for it.
 */
test.use({ serviceWorkers: 'block' });

const document = (body: string) =>
  `\\documentclass{article}\n\\usepackage{listings}\n\\begin{document}\n${body}\n\\end{document}\n`;

test('a late load of the listings data does not replace newer text', async ({
  page,
}) => {
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  let asked = false;
  await page.route(
    /\/(listings\/languages\.ts|languages-[^/]*\.js)/,
    async (route) => {
      asked = true;
      await held;
      await route.continue();
    }
  );
  const preview = page
    .frameLocator('latex-preview iframe')
    .locator('.latex-page');

  await page.goto('/');
  await setSource(page, document('Old text \\lstinline|x|.'));
  await expect.poll(() => asked).toBe(true);
  await setSource(page, document('New text.'));
  await expect(preview).toHaveText('New text.');

  const loaded = page.waitForResponse(/languages[-.]/);
  release();
  await (await loaded).finished();
  // Time for the module to run and any render it would cause.
  await page.waitForTimeout(500);
  await expect(preview).toHaveText('New text.');
});
