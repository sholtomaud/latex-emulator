import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';

/**
 * The built embed package (npm run build:embed → dist-embed/, ADR 0032) in
 * a host page under a sub-path whose CSP allows only its own origin
 * (e2e/support/embed-host.ts). e2e/specs/embed.spec.ts covers what the
 * components do; this covers that the package itself is whole. Vite's
 * library mode bundles assets differently from the app's build.
 */
const SOURCE =
  '\\documentclass{article}\n\\begin{document}\nHello wrld, $x^2$.\n\\begin{itemize}\n\\end{document}\n';

/** Everything that went wrong, warnings included: a blocked file may only warn. */
function problems(page: Page) {
  const found: string[] = [];
  page.on('pageerror', (err) => found.push(err.message));
  page.on('console', (msg) => {
    if (['error', 'warning'].includes(msg.type())) found.push(msg.text());
  });
  page.on('response', (res) => {
    if (res.status() >= 400) found.push(`${res.status()}: ${res.url()}`);
  });
  return found;
}

test('the package previews, checks syntax and checks spelling under a strict CSP', async ({
  page,
}) => {
  const found = problems(page);
  await page.goto('/');
  await page.evaluate((source) => {
    for (const [tag, property] of [
      ['latex-source-editor', 'value'],
      ['latex-document', 'source'],
    ] as const)
      Object.assign(document.querySelector(tag)!, { [property]: source });
  }, SOURCE);

  await expect(
    page.frameLocator('latex-document iframe').locator('.latex-page')
  ).toContainText('Hello wrld');
  const editor = page.locator('latex-source-editor');
  await expect(editor.locator('.squiggly-error').first()).toBeVisible();
  // The dictionaries reached the language worker.
  await expect(editor.locator('.squiggly-info').first()).toBeVisible();
  expect(found).toEqual([]);
});

test("Monaco's icon font loads from the package", async ({ page }) => {
  const found = problems(page);
  await page.goto('/');
  await expect(
    page.locator('latex-source-editor .monaco-editor')
  ).toBeVisible();
  const loaded = await page.evaluate(
    async () => (await document.fonts.load('16px codicon')).length
  );
  expect(loaded).toBe(1);
  expect(found).toEqual([]);
});

test('what a host sets before the package has loaded is kept', async ({
  page,
}) => {
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route('**/latex-emulator.js', async (route) => {
    await held;
    await route.continue();
  });
  await page.goto('/', { waitUntil: 'commit' });
  await page.locator('latex-source-editor').waitFor({ state: 'attached' });
  await page.evaluate(() => {
    const editor = document.querySelector('latex-source-editor')!;
    editor.figures = [{ name: 'levels.svg', title: 'Levels' }];
    editor.value = 'Early.';
  });
  release();
  await expect(
    page.locator('latex-source-editor .monaco-editor')
  ).toBeVisible();
  expect(
    await page.evaluate(() => {
      const editor = document.querySelector('latex-source-editor')!;
      return [editor.figures.length, editor.value];
    })
  ).toEqual([1, 'Early.']);
});
