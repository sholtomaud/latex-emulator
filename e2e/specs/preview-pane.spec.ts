import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import { editorReady, setSource } from '../support/editor.ts';
import { openView } from '../support/views.ts';

/**
 * The preview as a pane (#217): closed and brought back, alone, pinned or
 * over the editor, with a divider; and what gives way in a narrow window.
 */

const pane = (page: Page) =>
  page.getByRole('region', { name: 'Document preview' });
const toggle = (page: Page) =>
  page.getByRole('button', { name: 'Toggle preview' });
const button = (page: Page, name: string) =>
  pane(page).getByRole('button', { name });
const sheet = (page: Page) =>
  page.frameLocator('latex-preview iframe').locator('.latex-page');
const box = async (page: Page, selector: string) =>
  (await page.locator(selector).boundingBox())!;

async function start(page: Page, width = 1280, height = 800) {
  await page.setViewportSize({ width, height });
  await page.goto('/');
  await editorReady(page);
  await expect(sheet(page).locator('p').first()).toBeVisible();
}

const scrollTop = (page: Page) =>
  page.evaluate(
    () =>
      document.querySelector<HTMLIFrameElement>('latex-preview iframe')!
        .contentWindow!.scrollY
  );

test('closed, the editor has the room; brought back, the page is where it was', async ({
  page,
}) => {
  await start(page);
  await pane(page).getByLabel('Zoom level').selectOption('1.5');
  await page.evaluate(() =>
    document
      .querySelector<HTMLIFrameElement>('latex-preview iframe')!
      .contentWindow!.scrollTo({ top: 300, behavior: 'instant' })
  );
  const before = await box(page, '.pane-editor');
  await button(page, 'Close preview').click();
  await expect(pane(page)).toBeHidden();
  await expect(toggle(page)).toBeFocused();
  await expect(toggle(page)).toHaveAttribute('aria-expanded', 'false');
  expect((await box(page, '.pane-editor')).width).toBeCloseTo(1280 - 48, 0);

  // Remembered.
  await toggle(page).click();
  await expect(pane(page)).toBeVisible();
  expect((await box(page, '.pane-editor')).width).toBeCloseTo(before.width, 0);
  expect(await scrollTop(page)).toBeCloseTo(300, 0);
  await expect(pane(page).getByLabel('Zoom level')).toHaveValue('1.5');
  await toggle(page).click();
  await page.reload();
  await editorReady(page);
  await expect(pane(page)).toBeHidden();
  await toggle(page).click();
  await expect(sheet(page).locator('p').first()).toBeVisible();
});

test('closed, it still follows the text, and prints the same page', async ({
  page,
}) => {
  await start(page);
  const lines = () =>
    sheet(page).evaluate((el) => {
      const range = el.ownerDocument.createRange();
      const p = [...el.querySelectorAll('p')].at(-1)!;
      range.selectNodeContents(p);
      const { offsetWidth, offsetHeight } = el as HTMLElement;
      return [offsetWidth, offsetHeight, range.getClientRects().length];
    });
  const text = `\\documentclass{article}\n\\begin{document}\n${'Energy flows through the ecosystem. '.repeat(40)}\n\\end{document}\n`;
  await setSource(page, text);
  await expect(sheet(page)).toContainText('Energy flows');
  const open = await lines();
  await button(page, 'Close preview').click();
  await setSource(page, text.replace('Energy flows', 'Enough flows'));
  await expect(sheet(page)).toContainText('Enough flows');
  expect(await lines()).toEqual(open);

  await page.evaluate(() => {
    const win = document.querySelector<HTMLIFrameElement>(
      'latex-preview iframe'
    )!.contentWindow!;
    win.print = () => {
      (window as unknown as { printed: string }).printed =
        win.document.body.textContent;
    };
  });
  await page.keyboard.press('ControlOrMeta+p');
  await expect
    .poll(() =>
      page.evaluate(() => (window as unknown as { printed?: string }).printed)
    )
    .toContain('Enough flows');
});

test('only the page: the editor makes way, and comes back when needed', async ({
  page,
}) => {
  await start(page);
  await button(page, 'Show only the page').click();
  await expect(page.locator('.pane-editor')).toBeHidden();
  expect((await box(page, '.pane-preview')).width).toBeCloseTo(1232, 0);
  await button(page, 'Show only the page').click();
  await expect(page.locator('.pane-editor')).toBeVisible();

  // Closing it leaves the editor, not nothing.
  await button(page, 'Show only the page').click();
  await button(page, 'Close preview').click();
  await expect(page.locator('.pane-editor')).toBeVisible();
});

test('unpinned, it lies over the editor and goes when you go back to it', async ({
  page,
}) => {
  await start(page);
  await button(page, 'Pin preview').click();
  expect((await box(page, '.pane-editor')).width).toBeCloseTo(1232, 0);
  const over = await box(page, '.pane-preview');
  expect(over.x + over.width).toBeCloseTo(1280, 0);
  await page
    .locator('latex-editor .monaco-editor')
    .click({ position: { x: 200, y: 200 } });
  await expect(pane(page)).toBeHidden();
  await toggle(page).click();
  await expect(pane(page)).toBeVisible();
  await expect(button(page, 'Pin preview')).toHaveAttribute(
    'aria-pressed',
    'false'
  );
  await button(page, 'Pin preview').click();
  expect((await box(page, '.pane-editor')).width).toBeLessThan(700);
});

test('the divider: dragged, or moved with the keys, and remembered', async ({
  page,
}) => {
  await start(page, 1400);
  const handle = page.getByRole('separator', { name: 'Resize preview' });
  const h = (await handle.boundingBox())!;
  await page.mouse.move(h.x + h.width / 2, 400);
  await page.mouse.down();
  // Left, over the editor, and back over the page.
  await page.mouse.move(500, 400, { steps: 4 });
  expect((await box(page, '.pane-preview')).x).toBeCloseTo(500, -1);
  await page.mouse.move(850, 400, { steps: 4 });
  await page.mouse.up();
  expect((await box(page, '.pane-preview')).x).toBeCloseTo(850, -1);
  const { width } = await box(page, '.pane-preview');
  await handle.focus();
  await page.keyboard.press('ArrowLeft');
  expect((await box(page, '.pane-preview')).width).toBeGreaterThan(width);
  await page.reload();
  await editorReady(page);
  expect((await box(page, '.pane-preview')).width).toBeGreaterThan(width);
  await handle.focus();
  await page.keyboard.press('Enter');
  expect((await box(page, '.pane-preview')).width).toBeCloseTo(676, 0);
});

test('the side bar’s edge: dragged, or moved with the keys, and remembered', async ({
  page,
}) => {
  await start(page, 1400);
  const handle = page.getByRole('separator', { name: 'Resize side bar' });
  await expect(handle).toBeHidden();
  await openView(page, 'Plan');
  const width = async () => (await box(page, 'document-explorer')).width;
  expect(await width()).toBeCloseTo(240, 0);
  const h = (await handle.boundingBox())!;
  await page.mouse.move(h.x + h.width / 2, 400);
  await page.mouse.down();
  // Right, over the editor.
  await page.mouse.move(48 + 400, 400, { steps: 4 });
  await page.mouse.up();
  await expect.poll(width).toBeCloseTo(400, -1);
  expect((await box(page, '.pane-editor')).x).toBeCloseTo(448, -1);

  const before = await width();
  await handle.focus();
  await page.keyboard.press('ArrowLeft');
  await expect.poll(width).toBeCloseTo(before - 16, 0);
  // As wide as it goes: the editor and the preview keep their minimums.
  await page.keyboard.press('End');
  await expect.poll(width).toBeCloseTo(600, 0);
  await page.setViewportSize({ width: 1200, height: 800 });
  await expect.poll(width).toBeCloseTo(1200 - 48 - 640, 0);
  expect((await box(page, '.pane-editor')).width).toBeCloseTo(320, 0);
  expect((await box(page, '.pane-preview')).width).toBeCloseTo(320, 0);

  // Every view has it, and so does the next visit.
  await openView(page, 'References');
  await page.setViewportSize({ width: 1400, height: 800 });
  await page.reload();
  await editorReady(page);
  await expect.poll(width).toBeCloseTo(600, 0);
  await expect(handle).toHaveAttribute('aria-valuenow', '600');
});

/** The page lays itself out a moment after setViewportSize returns. */
async function resizeTo(page: Page, width: number): Promise<void> {
  await page.setViewportSize({ width, height: 800 });
  await page.waitForFunction((w) => window.innerWidth === w, width);
  await page.evaluate(
    () =>
      new Promise((done) =>
        requestAnimationFrame(() => requestAnimationFrame(done))
      )
  );
}

test('in a narrow window the side bar floats, and nothing covers the preview', async ({
  page,
}) => {
  await start(page, 1280);
  await openView(page, 'References');
  await page.getByRole('button', { name: 'Assistant', exact: true }).click();
  const side = page.locator('document-explorer');
  const covered = async () => {
    const p = await box(page, '.pane-preview');
    for (const s of ['document-explorer', 'assistant-panel']) {
      const b = await page.locator(s).boundingBox();
      if (!b) continue;
      expect(
        b.x + b.width <= p.x + 1 || b.x >= p.x + p.width - 1,
        `${s} covers the preview`
      ).toBe(true);
    }
    expect(p.width).toBeGreaterThanOrEqual(320);
    expect((await box(page, '.pane-editor')).width).toBeGreaterThanOrEqual(319);
  };
  // Every panel in its own column.
  await covered();
  expect((await box(page, '.pane-editor')).x).toBeCloseTo(288, 0);

  await resizeTo(page, 1150);
  await covered();
  expect((await box(page, '.pane-editor')).x).toBeCloseTo(48, 0);
  await expect(side).toBeVisible();
  await resizeTo(page, 850);
  await covered();

  // What was open is back in its place when there is room.
  await resizeTo(page, 1280);
  expect((await box(page, '.pane-editor')).x).toBeCloseTo(288, 0);

  // Floating, it goes when you click into the text.
  await resizeTo(page, 1150);
  await page
    .locator('latex-editor .monaco-editor')
    .click({ position: { x: 330, y: 200 } });
  await expect(side).toBeHidden();
});

test('on a phone, closing the preview gives the editor the height', async ({
  page,
}) => {
  await start(page, 390, 844);
  const half = (await box(page, '.pane-editor')).height;
  await button(page, 'Close preview').click();
  expect((await box(page, '.pane-editor')).height).toBeGreaterThan(half * 1.9);
  await expect(toggle(page)).toBeInViewport({ ratio: 1 });
  await toggle(page).click();
  await button(page, 'Show only the page').click();
  expect((await box(page, '.pane-preview')).height).toBeGreaterThan(half * 1.9);
});
