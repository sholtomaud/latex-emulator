import { test, expect } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';
import { editorReady, setSource } from '../support/editor.ts';

/**
 * Zooming the rendered document (#127): on screen only, so the page's
 * line breaks and the PDF never change.
 */
const sheetIn = (page: Page, host = 'latex-preview') =>
  page.frameLocator(`${host} iframe`).locator('.latex-page');

/**
 * The page's size on screen over its layout size (its computed width,
 * which, unlike offsetWidth, isn't rounded to a whole pixel).
 */
const scale = (sheet: Locator) =>
  sheet.evaluate(
    (el) =>
      el.getBoundingClientRect().width / parseFloat(getComputedStyle(el).width)
  );

const level = (page: Page) => page.getByLabel('Zoom level');
const button = (page: Page, name: string) =>
  page.getByRole('button', { name, exact: true });

/** Text of the element nearest the middle of the preview. */
const middle = (page: Page) =>
  sheetIn(page).evaluate((el) => {
    const doc = el.ownerDocument;
    const win = doc.defaultView!;
    return doc
      .elementFromPoint(win.innerWidth / 2, win.innerHeight / 2)!
      .closest('p')?.textContent;
  });

const LONG = [
  '\\documentclass{article}',
  '\\begin{document}',
  ...Array.from(
    { length: 60 },
    (_, i) =>
      `Paragraph number ${i} has enough words in it to run over several lines of the page, so that where its lines break is worth comparing between zoom levels, and so that it is tall enough to find in the middle of the pane.\n`
  ),
  '\\end{document}',
  '',
].join('\n');

test.describe('zoom', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/');
    await editorReady(page);
    await expect(sheetIn(page).locator('p').first()).toBeVisible();
  });

  test('the buttons and the menu change the size of the page', async ({
    page,
  }) => {
    await level(page).selectOption('100%');
    await expect.poll(() => scale(sheetIn(page))).toBeCloseTo(1, 3);
    await button(page, 'Zoom in').click();
    await expect.poll(() => scale(sheetIn(page))).toBeCloseTo(1.1, 3);
    await expect(level(page).locator('option:checked')).toHaveText('110%');
    await button(page, 'Zoom out').click();
    await button(page, 'Zoom out').click();
    await expect.poll(() => scale(sheetIn(page))).toBeCloseTo(0.9, 3);
    await level(page).selectOption('400%');
    await expect.poll(() => scale(sheetIn(page))).toBeCloseTo(4, 3);
    await expect(button(page, 'Zoom in')).toBeDisabled();
  });

  test('page width fills a pane wider than the page; automatic does not', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 2400, height: 900 });
    await expect.poll(() => scale(sheetIn(page))).toBeCloseTo(1, 3);
    await level(page).selectOption('width');
    await expect.poll(() => scale(sheetIn(page))).toBeGreaterThan(1.2);
    // It follows the pane.
    await page.setViewportSize({ width: 1000, height: 900 });
    await expect.poll(() => scale(sheetIn(page))).toBeLessThan(0.7);
  });

  test('a zoomed page scrolls to both of its edges', async ({ page }) => {
    await level(page).selectOption('200%');
    const edges = await sheetIn(page).evaluate((el) => {
      const win = el.ownerDocument.defaultView!;
      win.scrollTo(0, 0);
      const left = el.getBoundingClientRect().left;
      win.scrollTo(100_000, 0);
      return {
        left,
        right: el.getBoundingClientRect().right,
        width: win.innerWidth,
      };
    });
    expect(edges.left).toBeGreaterThanOrEqual(0);
    expect(edges.right).toBeLessThan(edges.width + 1); // whole-pixel scrolling
  });

  test('text width shows whole lines as large as the pane allows', async ({
    page,
  }) => {
    /** The first paragraph's sides, and the pane's width. */
    const text = () =>
      sheetIn(page)
        .locator('p')
        .first()
        .evaluate((el) => {
          const { left, right } = el.getBoundingClientRect();
          return {
            left,
            right,
            pane: el.ownerDocument.defaultView!.innerWidth,
          };
        });
    const fills = async () => {
      const { left, right, pane } = await text();
      return left >= 0 && right <= pane && right - left > pane - 60;
    };
    await level(page).selectOption('text');
    await expect.poll(fills).toBe(true);
    expect(await scale(sheetIn(page))).toBeGreaterThan(1);
    // It follows the pane, and is remembered.
    await page.setViewportSize({ width: 1000, height: 800 });
    await expect.poll(fills).toBe(true);
    await page.reload();
    await expect.poll(fills).toBe(true);
  });

  test('zooming keeps your place, and an edit keeps the zoom', async ({
    page,
  }) => {
    await setSource(page, LONG);
    await expect(sheetIn(page)).toContainText('Paragraph number 59');
    await level(page).selectOption('100%');
    await sheetIn(page)
      .getByText('Paragraph number 30 ')
      .evaluate((el) => el.scrollIntoView({ block: 'center' }));
    expect(await middle(page)).toContain('Paragraph number 30 ');
    await level(page).selectOption('200%');
    expect(await middle(page)).toContain('Paragraph number 30 ');
    await level(page).selectOption('50%');
    expect(await middle(page)).toContain('Paragraph number 30 ');
    await setSource(page, LONG.replace('number 59', 'number fifty-nine'));
    await expect(sheetIn(page)).toContainText('number fifty-nine');
    await expect.poll(() => scale(sheetIn(page))).toBeCloseTo(0.5, 3);
    expect(await middle(page)).toContain('Paragraph number 30 ');
  });

  test('keys and Ctrl+wheel zoom while the preview has them', async ({
    page,
  }) => {
    await level(page).selectOption('100%');
    await sheetIn(page).click();
    await page.keyboard.press('Control+=');
    await expect.poll(() => scale(sheetIn(page))).toBeCloseTo(1.1, 3);
    await page.keyboard.press('Control+-');
    await expect.poll(() => scale(sheetIn(page))).toBeCloseTo(1, 3);
    await page.keyboard.down('Control');
    await page.mouse.wheel(0, -100);
    await page.keyboard.up('Control');
    await expect.poll(() => scale(sheetIn(page))).toBeGreaterThan(1.1);
    await page.keyboard.press('Control+0');
    await expect(level(page)).toHaveValue('auto');
  });

  test('the level is remembered', async ({ page }) => {
    await level(page).selectOption('150%');
    await page.reload();
    await expect.poll(() => scale(sheetIn(page))).toBeCloseTo(1.5, 3);
    await expect(level(page).locator('option:checked')).toHaveText('150%');
  });

  test('zoom changes neither the line breaks nor the printed page', async ({
    page,
  }) => {
    await setSource(page, LONG);
    await expect(sheetIn(page)).toContainText('Paragraph number 59');
    // Layout height, which any changed line break would change, and where
    // each paragraph's lines start.
    const layout = () =>
      sheetIn(page).evaluate((el) => {
        const k =
          el.getBoundingClientRect().width / (el as HTMLElement).offsetWidth;
        return [...el.querySelectorAll('p')].map((p) => {
          const text = p.firstChild!;
          const starts: number[] = [];
          let top = -Infinity;
          for (let i = 0; i < text.textContent!.length; i++) {
            const r = p.ownerDocument.createRange();
            r.setStart(text, i);
            r.setEnd(text, i + 1);
            const at = r.getBoundingClientRect().top / k;
            if (at > top + 5) starts.push(i);
            top = Math.max(top, at);
          }
          return starts;
        });
      });
    await level(page).selectOption('100%');
    const lines = await layout();
    expect(lines[0]!.length).toBeGreaterThan(1);
    await level(page).selectOption('300%');
    expect(await layout()).toEqual(lines);
    await page.emulateMedia({ media: 'print' });
    expect(await scale(sheetIn(page))).toBeCloseTo(1, 3);
  });

  test('the bar fits on a phone screen', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    for (const name of ['Zoom out', 'Zoom in']) {
      const box = (await button(page, name).boundingBox())!;
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(390);
    }
  });
});

test('an embedding page sets the zoom and hears it change', async ({
  page,
}) => {
  await page.goto('embed.html');
  const sheet = sheetIn(page, 'latex-document');
  await expect(sheet.locator('header.maketitle')).toBeVisible();
  await page.evaluate(() => {
    const doc = document.querySelector('latex-document') as HTMLElement & {
      zoom: 'auto' | 'width' | number;
    };
    const w = window as unknown as { zooms: unknown[] };
    w.zooms = [];
    doc.addEventListener('latex-zoom', (e) =>
      w.zooms.push((e as CustomEvent<{ zoom: unknown }>).detail.zoom)
    );
    doc.zoom = 1.5;
  });
  await expect.poll(() => scale(sheet)).toBeCloseTo(1.5, 3);
  await expect(level(page).locator('option:checked')).toHaveText('150%');
  await button(page, 'Zoom in').click();
  await expect.poll(() => scale(sheet)).toBeCloseTo(1.75, 3);
  expect(
    await page.evaluate(() => (window as unknown as { zooms: unknown[] }).zooms)
  ).toEqual([1.5, 1.75]);
  // The host keeps the setting; the component stores nothing.
  expect(await page.evaluate(() => Object.keys(localStorage))).toEqual([]);
});

test('a moved embedded document keeps its zoom', async ({ page }) => {
  await page.goto('embed.html');
  const sheet = sheetIn(page, 'latex-document');
  await expect(sheet.locator('header.maketitle')).toBeVisible();
  await level(page).selectOption('150%');
  await expect.poll(() => scale(sheet)).toBeCloseTo(1.5, 3);
  await page.evaluate(() => {
    const pane = document.createElement('div');
    pane.style.display = 'contents';
    document.body.append(pane);
    pane.append(document.querySelector('latex-document')!);
  });
  // The browser has reloaded the iframe: the page in it is a new one.
  await expect(sheet.locator('header.maketitle')).toBeVisible();
  await expect.poll(() => scale(sheet)).toBeCloseTo(1.5, 3);
  await expect(level(page).locator('option:checked')).toHaveText('150%');
  await button(page, 'Zoom in').click();
  await expect.poll(() => scale(sheet)).toBeCloseTo(1.75, 3);
});

test('the workbench has the zoom too', async ({ page }) => {
  await page.goto('example-host.html');
  const sheet = sheetIn(page, 'latex-workbench');
  await expect(sheet.locator('header.maketitle')).toBeVisible();
  await page.evaluate(() => {
    const paper = document.querySelector('latex-workbench')!;
    paper.addEventListener('latex-zoom', (e) => {
      paper.dataset.heard = String(e.detail.zoom);
    });
    paper.zoom = 1.5;
  });
  await expect.poll(() => scale(sheet)).toBeCloseTo(1.5, 3);
  await level(page).selectOption('text');
  await expect(page.locator('latex-workbench')).toHaveAttribute(
    'data-heard',
    'text'
  );
  expect(
    await page.evaluate(() => document.querySelector('latex-workbench')!.zoom)
  ).toBe('text');
});
