import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import { editorInput, editorReady, setSource } from '../support/editor.ts';
import { openView } from '../support/views.ts';

/**
 * Track changes and the review margin (ADR 0035): edits recorded and marked
 * in the editor, accepted or rejected from cards beside the text, with
 * comments in the same margin. None of it is in the .tex.
 */

const SOURCE =
  '\\documentclass{article}\n\\begin{document}\nEnergy is the currency of systems.\n\nMemory is stored.\n\\end{document}\n';

const toggle = (page: Page) =>
  page.getByRole('button', { name: 'Track changes', exact: true });
const margin = (page: Page) =>
  page.getByRole('complementary', { name: 'Review margin' });
const cards = (page: Page) => margin(page).locator('change-card');
const threads = (page: Page) => margin(page).locator('.margin-thread');
const inserted = (page: Page) => page.locator('latex-editor .latex-inserted');
const deleted = (page: Page) => page.locator('latex-editor .latex-deleted');
const value = (page: Page) =>
  page.evaluate(
    () =>
      (document.querySelector('latex-editor') as unknown as { value: string })
        .value
  );

/** Double-click `word` where it is drawn in the editor. */
async function selectWord(page: Page, word: string) {
  const box = await page
    .locator('latex-editor .view-line', { hasText: word })
    .first()
    .evaluate((line, w) => {
      const walker = document.createTreeWalker(line, NodeFilter.SHOW_TEXT);
      for (let n = walker.nextNode(); n; n = walker.nextNode()) {
        const at = (n.textContent ?? '').replace(/\u00a0/g, ' ').indexOf(w);
        if (at < 0) continue;
        const r = document.createRange();
        r.setStart(n, at);
        r.setEnd(n, at + w.length);
        const b = r.getBoundingClientRect();
        return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
      }
      throw new Error(`${w} not drawn`);
    }, word);
  await page.mouse.dblclick(box.x, box.y);
}

async function typeOver(page: Page, word: string, text: string) {
  await selectWord(page, word);
  await page.keyboard.type(text);
}

/** How far a card is from the line its text is on, in pixels. */
async function offLevel(page: Page, card: string, text: string) {
  const c = (await margin(page).locator(card).boundingBox())!;
  const l = (await page
    .locator('latex-editor .view-line', { hasText: text })
    .first()
    .boundingBox())!;
  return Math.abs(c.y - l.y);
}

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await editorReady(page);
  await setSource(page, SOURCE);
});

test('edits are marked, and rejecting or accepting settles them', async ({
  page,
}) => {
  await expect(margin(page)).toBeHidden();
  await toggle(page).click();
  await expect(toggle(page)).toHaveAttribute('aria-pressed', 'true');

  await typeOver(page, 'currency', 'coin');
  await typeOver(page, 'stored', 'kept');
  await expect(inserted(page)).toHaveText(['coin', 'kept']);
  await expect(deleted(page)).toHaveText(['currency', 'stored']);
  await expect(cards(page)).toHaveCount(2);
  await expect(cards(page).first()).toContainText('You');
  await expect(cards(page).first()).toContainText('Replaced “currency” with');
  // The text is the edited text, with no marks in it.
  const edited = SOURCE.replace('currency', 'coin').replace('stored', 'kept');
  expect(await value(page)).toBe(edited);
  const preview = page.frameLocator('latex-preview iframe').locator('body');
  await expect(preview).toContainText('Energy is the coin of systems.');

  await cards(page).first().getByRole('button', { name: 'Reject' }).click();
  expect(await value(page)).toBe(SOURCE.replace('stored', 'kept'));
  await expect(cards(page)).toHaveCount(1);
  await cards(page).first().getByRole('button', { name: 'Accept' }).click();
  await expect(margin(page)).toBeHidden();
  await expect(inserted(page)).toHaveCount(0);
  expect(await value(page)).toBe(SOURCE.replace('stored', 'kept'));
});

test('undo brings a rejected change back', async ({ page }) => {
  await toggle(page).click();
  await typeOver(page, 'currency', 'coin');
  await cards(page).first().getByRole('button', { name: 'Reject' }).click();
  expect(await value(page)).toBe(SOURCE);
  await editorInput(page).focus();
  await page.keyboard.press('ControlOrMeta+z');
  await expect(cards(page)).toHaveCount(1);
  await expect(inserted(page)).toHaveText('coin');
});

test('reject all restores the original; the shortcut stops tracking', async ({
  page,
}) => {
  await editorInput(page).focus();
  await page.keyboard.press('ControlOrMeta+Shift+e');
  await expect(toggle(page)).toHaveAttribute('aria-pressed', 'true');
  await typeOver(page, 'currency', 'coin');
  await typeOver(page, 'stored', 'kept');
  await margin(page).getByRole('button', { name: 'Reject all' }).click();
  expect(await value(page)).toBe(SOURCE);

  await editorInput(page).focus();
  await page.keyboard.press('ControlOrMeta+Shift+e');
  await expect(toggle(page)).toHaveAttribute('aria-pressed', 'false');
  await typeOver(page, 'currency', 'coin');
  await expect(inserted(page)).toHaveCount(0);
});

test('changes and the switch survive a reload', async ({ page }) => {
  await toggle(page).click();
  await typeOver(page, 'currency', 'coin');
  await page.waitForTimeout(900);
  await page.reload();
  await editorReady(page);
  await expect(toggle(page)).toHaveAttribute('aria-pressed', 'true');
  await expect(inserted(page)).toHaveText('coin');
  await expect(deleted(page)).toHaveText('currency');
  await margin(page).getByRole('button', { name: 'Reject all' }).click();
  expect(await value(page)).toBe(SOURCE);
});

test('a comment is written and answered in the margin, level with its text', async ({
  page,
}) => {
  await selectWord(page, 'Memory');
  await page.keyboard.press('ControlOrMeta+Alt+m');
  const input = margin(page).getByLabel('Comment', { exact: true });
  await expect(input).toBeFocused();
  await input.fill('Whose memory?');
  await input.press('ControlOrMeta+Enter');
  await expect(threads(page)).toHaveCount(1);
  await expect(threads(page).first()).toContainText(/You\s*Whose memory\?/);
  await expect
    .poll(() => offLevel(page, '.margin-thread', 'Memory'))
    .toBeLessThan(4);

  await threads(page).first().getByLabel('Reply').fill('The system’s.');
  await threads(page).first().getByRole('button', { name: 'Reply' }).click();
  await expect(threads(page).first()).toContainText('The system’s.');
  await threads(page).first().getByRole('button', { name: 'Resolve' }).click();
  await expect(margin(page)).toBeHidden();
  expect(await value(page)).toBe(SOURCE);
});

test('cards scroll with the text and never overlap', async ({ page }) => {
  const filler = Array.from({ length: 80 }, (_, i) => `Line ${i}.\n`).join('');
  await setSource(
    page,
    SOURCE.replace('\\end{document}', `${filler}\\end{document}`)
  );
  await page.keyboard.press('ControlOrMeta+Home');
  await toggle(page).click();
  await typeOver(page, 'Energy', 'Power');
  await typeOver(page, 'currency', 'coin');
  await typeOver(page, 'stored', 'kept');
  await expect(cards(page)).toHaveCount(3);
  // With no card in use, each sits at its text or just below the last.
  await page.locator('latex-editor .view-line', { hasText: 'Line 5.' }).click();
  await expect(margin(page).locator('.focused')).toHaveCount(0);
  await expect
    .poll(() => offLevel(page, 'change-card >> nth=0', 'Power'))
    .toBeLessThan(4);
  const boxes = await cards(page).evaluateAll((els) =>
    els.map((e) => {
      const b = e.getBoundingClientRect();
      return [b.top, b.bottom];
    })
  );
  for (let i = 1; i < boxes.length; i++)
    expect(boxes[i][0]).toBeGreaterThanOrEqual(boxes[i - 1][1]);

  const host = (await page.locator('latex-editor .host').boundingBox())!;
  await page.mouse.move(host.x + 100, host.y + 200);
  await page.mouse.wheel(0, 30);
  await expect
    .poll(
      async () => boxes[0][0] - (await cards(page).first().boundingBox())!.y
    )
    .toBeGreaterThan(10);
  expect(await offLevel(page, 'change-card >> nth=0', 'Power')).toBeLessThan(4);
});

test('without room or when hidden, the Comments view has the changes', async ({
  page,
}) => {
  await toggle(page).click();
  await typeOver(page, 'currency', 'coin');
  await margin(page).getByRole('button', { name: 'Hide the margin' }).click();
  await expect(margin(page)).toBeHidden();
  await openView(page, 'Comments');
  const view = page.getByRole('region', { name: 'Comments' });
  await expect(view.locator('change-card')).toHaveCount(1);
  await view.getByRole('checkbox', { name: 'Show beside the text' }).check();
  // At this width the side bar leaves too little room beside the editor.
  await expect(margin(page)).toBeHidden();
  await page.getByRole('button', { name: 'Toggle documents' }).click();
  await expect(margin(page)).toBeVisible();
  await page.getByRole('button', { name: 'Toggle documents' }).click();
  await view.getByRole('button', { name: 'Accept all' }).click();
  await expect(view.locator('change-card')).toHaveCount(0);
  expect(await value(page)).toBe(SOURCE.replace('currency', 'coin'));
});

test('clicking a card selects its text', async ({ page }) => {
  await toggle(page).click();
  await typeOver(page, 'stored', 'kept');
  await cards(page).first().getByText('Replaced').click();
  await expect(cards(page).first()).toHaveClass(/focused/);
  await page.keyboard.type('held');
  expect(await value(page)).toBe(SOURCE.replace('stored', 'held'));
  await expect(cards(page).first()).toContainText('“held”');
});
