import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import { editorReady, selectWord, setSource } from '../support/editor.ts';
import { openView } from '../support/views.ts';

/**
 * Where the comments and changes go (ADR 0094): by themselves, or pinned
 * beside the LaTeX, beside the page or at the window's edge.
 */

const SOURCE =
  '\\documentclass{article}\n\\begin{document}\nEnergy is the currency of systems.\n\nMemory is stored.\n\\end{document}\n';

/** Only the ones that show have a role. */
const margin = (page: Page) =>
  page.getByRole('complementary', { name: 'Review margin' });
const card = (page: Page) => margin(page).locator('change-card');
const shownIn = (page: Page, place: string) =>
  expect(
    page.locator(`review-margin[data-place="${place}"] .margin`)
  ).toBeVisible();
const pinTo = (page: Page, place: string) =>
  margin(page)
    .getByLabel('Where the comments and changes go')
    .selectOption(place);
const preview = (page: Page) =>
  page.getByRole('button', { name: 'Toggle preview' });
const marks = (page: Page) =>
  page.getByRole('button', { name: 'Show marks on the page' });
/** How far the card is from its line in the editor, in pixels. */
const offLevel = async (page: Page) => {
  const c = (await card(page).boundingBox())!;
  const line = page.locator('latex-editor .view-line', { hasText: 'coin' });
  return Math.abs(c.y - (await line.first().boundingBox())!.y);
};

test.use({ viewport: { width: 1600, height: 900 } });

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await editorReady(page);
  await setSource(page, SOURCE);
  await page
    .getByRole('button', { name: 'Track changes', exact: true })
    .click();
  await selectWord(page, 'currency');
  await page.keyboard.type('coin');
  await expect(card(page)).toHaveCount(1);
});

test('with the page closed, marks on, the cards are beside the LaTeX', async ({
  page,
}) => {
  await marks(page).click();
  await shownIn(page, 'page');
  await preview(page).click();
  await shownIn(page, 'editor');
  await expect(margin(page)).toHaveCount(1);
  await card(page).getByRole('button', { name: 'Reject' }).click();
  await expect(margin(page)).toHaveCount(0);
});

test('at the window’s edge it stays put as panels open and close, and after a reload', async ({
  page,
}) => {
  await pinTo(page, 'window');
  await shownIn(page, 'window');
  await expect(margin(page)).toHaveCount(1);
  // The keyboard is still on the choice.
  await expect(
    margin(page).getByLabel('Where the comments and changes go')
  ).toBeFocused();
  await expect.poll(() => offLevel(page)).toBeLessThan(4);
  const place = (await margin(page).boundingBox())!;
  expect(place.x + place.width).toBe(1600);
  const still = async () =>
    expect(await margin(page).boundingBox()).toEqual(place);

  await page.getByRole('button', { name: /^(Chat|Assistant)$/ }).click();
  await still();
  await marks(page).click();
  await still();
  await preview(page).click();
  await still();
  await openView(page, 'Comments');
  await still();

  // A card still selects its text.
  await card(page).locator('.change-text').click();
  await expect(card(page)).toHaveClass(/focused/);

  await page.waitForTimeout(700);
  await page.reload();
  await editorReady(page);
  await expect(card(page)).toHaveCount(1);
  await still();

  // Settled: the pinned panel stays, and says it is empty.
  await card(page).getByRole('button', { name: 'Accept' }).click();
  await expect(margin(page)).toContainText('No comments or changes');
  await margin(page).getByRole('button', { name: 'Hide the margin' }).click();
  await expect(margin(page)).toHaveCount(0);
});

test('pinned beside the page or the LaTeX, whatever the marks', async ({
  page,
}) => {
  await pinTo(page, 'page');
  await shownIn(page, 'page');
  // Level with its text on the page, which shows no marks.
  const text = page
    .frameLocator('latex-preview iframe')
    .getByText('Energy is the coin');
  await expect
    .poll(async () =>
      Math.abs(
        (await card(page).boundingBox())!.y - (await text.boundingBox())!.y
      )
    )
    .toBeLessThan(12);
  // The page closes: they are beside the LaTeX until it is back.
  await preview(page).click();
  await shownIn(page, 'editor');
  await preview(page).click();
  await shownIn(page, 'page');

  await pinTo(page, 'editor');
  await marks(page).click();
  await shownIn(page, 'editor');
  await expect(margin(page)).toHaveCount(1);
  await pinTo(page, 'auto');
  await shownIn(page, 'page');
});

test('only the page showing: the edge has the cards, level with the page', async ({
  page,
}) => {
  await pinTo(page, 'window');
  await page.getByRole('button', { name: 'Show only the page' }).click();
  await shownIn(page, 'window');
  const text = page
    .frameLocator('latex-preview iframe')
    .getByText('Energy is the coin');
  await expect
    .poll(async () =>
      Math.abs(
        (await card(page).boundingBox())!.y - (await text.boundingBox())!.y
      )
    )
    .toBeLessThan(50);
});

test('chosen from the Comments view too', async ({ page }) => {
  await openView(page, 'Comments');
  await page
    .locator('comments-panel')
    .getByLabel('Where the comments and changes go')
    .selectOption('window');
  await shownIn(page, 'window');
});

test('the toolbar’s Review button closes and opens the pinned panel', async ({
  page,
}) => {
  const review = page
    .getByRole('banner')
    .getByRole('button', { name: 'Review', exact: true });
  await pinTo(page, 'window');
  // With nothing in it either: pinned, it doesn't send you to the side bar.
  await card(page).getByRole('button', { name: 'Reject' }).click();
  await expect(card(page)).toHaveCount(0);
  await shownIn(page, 'window');
  await expect(review).toHaveAttribute('aria-expanded', 'true');
  await review.click();
  await expect(margin(page)).toHaveCount(0);
  await expect(review).toHaveAttribute('aria-expanded', 'false');
  await review.click();
  await shownIn(page, 'window');
  await expect(review).toHaveAttribute('aria-expanded', 'true');
});
