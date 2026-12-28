import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import { editorInput, editorReady, setSource } from '../support/editor.ts';

/**
 * Comments and tracked changes marked on the rendered page (ADR 0043), with
 * their cards beside it. The marks move nothing and never print.
 */

const SOURCE =
  '\\documentclass{article}\n\\begin{document}\nEnergy is the currency of systems, and memory is what they keep of it when the flows that fed them have gone.\n\nThe formula $x^2$ stays.\n\\end{document}\n';

const frame = (page: Page) => page.frameLocator('latex-preview iframe');
const toggle = (page: Page) =>
  page.getByRole('button', { name: 'Show marks on the page' });
const margin = (page: Page) =>
  page.getByRole('complementary', { name: 'Review margin' });

/** What the page highlights as `name`. */
const highlighted = (page: Page, name: string) =>
  frame(page)
    .locator('body')
    .evaluate((_, n) => {
      const ranges = (CSS.highlights.get(n) ?? []) as Iterable<Range>;
      return [...ranges].map((r) => r.toString()).join('');
    }, name);

/** Where every line of the page's text is. */
const lines = (page: Page) =>
  frame(page)
    .locator('.latex-document p')
    .evaluateAll((ps) =>
      ps.flatMap((p) => {
        const r = document.createRange();
        r.selectNodeContents(p);
        return [...r.getClientRects()].map((b) => [b.x, b.y, b.width]);
      })
    );

/**
 * Pixels a reader could tell apart. Text painted in pieces, even in the same
 * colour, can differ by a shade where the pieces meet.
 */
const visiblyDifferent = (page: Page, a: Buffer, b: Buffer) =>
  page.evaluate(
    async (images) => {
      const [x, y] = await Promise.all(
        images.map(async (data) => {
          const image = new Image();
          image.src = `data:image/png;base64,${data}`;
          await image.decode();
          const { width, height } = image;
          const canvas = new OffscreenCanvas(width, height);
          const c = canvas.getContext('2d')!;
          c.drawImage(image, 0, 0);
          return c.getImageData(0, 0, width, height).data;
        })
      );
      if (x.length !== y.length) return Infinity;
      return x.reduce((n, v, i) => n + (Math.abs(v - y[i]) > 24 ? 1 : 0), 0);
    },
    [a.toString('base64'), b.toString('base64')]
  );

/** Select `text` in the editor, by its place in the source. */
async function select(page: Page, text: string) {
  await editorInput(page).focus();
  await page.keyboard.press('ControlOrMeta+Home');
  const at = SOURCE.indexOf(text);
  const before = SOURCE.slice(0, at).split('\n');
  for (let i = 1; i < before.length; i++)
    await page.keyboard.press('ArrowDown');
  // Alt/Option-free: the paragraphs here wrap, so count characters.
  await page.keyboard.press('Home');
  for (let i = 0; i < before.at(-1)!.length; i++)
    await page.keyboard.press('ArrowRight');
  for (let i = 0; i < text.length; i++)
    await page.keyboard.press('Shift+ArrowRight');
}

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await editorReady(page);
  await setSource(page, SOURCE);
  await expect(frame(page).locator('body')).toContainText('Energy is');
  await expect(toggle(page)).toBeHidden();
  await page
    .getByRole('button', { name: 'Track changes', exact: true })
    .click();
  await select(page, 'currency');
  await page.keyboard.type('coin');
  await expect(toggle(page)).toBeVisible();
});

test('changes and comments are marked, with their cards beside the page', async ({
  page,
}) => {
  await expect(margin(page).locator('change-card')).toHaveCount(1);
  await expect(frame(page).locator('body')).toContainText('the coin of');
  // Page width fixed, so showing the margin doesn't rescale what is compared.
  await page.getByLabel('Zoom level').selectOption('0.5');
  const before = await lines(page);
  await toggle(page).click();
  await expect(toggle(page)).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(() => highlighted(page, 'inserted-focused')).toBe('coin');
  const caret = frame(page).locator('.page-caret');
  await expect(caret).toHaveCount(1);
  await expect(caret).toHaveAttribute('title', 'Deleted: currency');
  // One margin, beside the page and level with the text there.
  await expect(margin(page)).toHaveCount(1);
  await expect(page.locator('latex-preview review-margin')).toBeVisible();
  const card = margin(page).locator('change-card');
  const mark = (await caret.boundingBox())!;
  await expect
    .poll(async () => Math.abs((await card.boundingBox())!.y - mark.y))
    .toBeLessThan(4);
  // The same lines, only moved sideways as the page is centred again.
  const after = await lines(page);
  expect(after.map(([, y, w]) => [y, w])).toEqual(
    before.map(([, y, w]) => [y, w])
  );

  await page.keyboard.press('Escape');
  await editorInput(page).focus();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.press('ControlOrMeta+Alt+m');
  const input = margin(page).getByLabel('Comment', { exact: true });
  await input.fill('All of it?');
  await input.press('ControlOrMeta+Enter');
  await expect
    .poll(() => highlighted(page, 'comment-focused'))
    .toContain('Energy is the coin of systems');
  await expect(frame(page).locator('math')).toHaveAttribute(
    'data-mark',
    'comment-focused'
  );

  await toggle(page).click();
  await expect(caret).toHaveCount(0);
  expect(await highlighted(page, 'inserted-focused')).toBe('');
  await expect(page.locator('latex-editor review-margin')).toBeVisible();
});

test('clicking a mark picks its card; settling it clears the mark', async ({
  page,
}) => {
  await toggle(page).click();
  await editorInput(page).focus();
  await page.keyboard.press('ControlOrMeta+End');
  const card = margin(page).locator('change-card');
  await expect(card).not.toHaveClass(/focused/);
  await frame(page).locator('.page-caret').click();
  await expect(card).toHaveClass(/focused/);
  await card.getByRole('button', { name: 'Reject' }).click();
  await expect(frame(page).locator('body')).toContainText('the currency of');
  await expect(frame(page).locator('.page-caret')).toHaveCount(0);
  await expect(toggle(page)).toBeHidden();
});

test('the choice is remembered, and marks never print', async ({ page }) => {
  await toggle(page).click();
  await page.waitForTimeout(900); // saved
  await page.reload();
  await editorReady(page);
  await expect(toggle(page)).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(() => highlighted(page, 'inserted')).toBe('coin');

  // Without the margin, the page is as wide with marks as without.
  await margin(page).getByRole('button', { name: 'Hide the margin' }).click();
  await expect(margin(page)).toHaveCount(0);
  const sheet = frame(page).locator('.latex-page');
  await page.emulateMedia({ media: 'print' });
  await expect(frame(page).locator('.page-caret')).toBeHidden();
  const marked = await sheet.screenshot();
  await toggle(page).evaluate((b) => (b as HTMLButtonElement).click());
  await expect(frame(page).locator('.page-caret')).toHaveCount(0);
  expect(await visiblyDifferent(page, marked, await sheet.screenshot())).toBe(
    0
  );
});
