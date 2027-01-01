import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import { editorInput, editorReady, setSource } from '../support/editor.ts';

/**
 * The toolbar's buttons for the assistant's panels (#249): the chat, the
 * plan, and the comments and changes, each opened and closed from its own,
 * which shows whether it is open however that came about.
 */

const group = (page: Page) =>
  page.getByRole('banner').getByRole('group', { name: 'Assistants' });
const button = (page: Page, name: string) =>
  group(page).getByRole('button', { name, exact: true });
const chat = (page: Page) => button(page, 'Assistant');
const plan = (page: Page) => button(page, 'Plan');
const review = (page: Page) => button(page, 'Comments and changes');
const margin = (page: Page) =>
  page.getByRole('complementary', { name: 'Review margin' });
const view = (page: Page, name: string) =>
  page.getByRole('tabpanel', { name, exact: true });

const open = (b: ReturnType<typeof button>, yes: boolean) =>
  expect(b).toHaveAttribute('aria-expanded', String(yes));

async function start(page: Page, width = 1600) {
  await page.setViewportSize({ width, height: 900 });
  await page.goto('/');
  await editorReady(page);
  await setSource(
    page,
    '\\documentclass{article}\n\\begin{document}\nEnergy is the currency of systems.\n\\end{document}\n'
  );
}

/** A tracked change, which the margin has a card for. */
async function change(page: Page) {
  await page.getByRole('button', { name: 'Track changes' }).click();
  await editorInput(page).focus();
  await page.keyboard.press('ControlOrMeta+End');
  await page.keyboard.type('% one');
}

test('the chat and the plan open and close from their buttons', async ({
  page,
}) => {
  await start(page);
  await expect(group(page).getByRole('button')).toHaveCount(3);
  await plan(page).click();
  await expect(view(page, 'Plan')).toBeVisible();
  await open(plan(page), true);
  await chat(page).click();
  await open(chat(page), true);
  await open(plan(page), true);

  // Another view in the side bar: the plan isn't showing.
  await page.keyboard.press('ControlOrMeta+k');
  await page.keyboard.press('r');
  await open(plan(page), false);
  await plan(page).click();
  await plan(page).click();
  await expect(view(page, 'Plan')).toBeHidden();
  await open(plan(page), false);
});

test('the comments and changes: beside the text when there is something to show there', async ({
  page,
}) => {
  await start(page);
  await open(review(page), false);
  await change(page);
  await expect(margin(page)).toBeVisible();
  await open(review(page), true);

  await review(page).click();
  await expect(margin(page)).toBeHidden();
  await open(review(page), false);
  await review(page).click();
  await expect(margin(page)).toBeVisible();

  // Its own × closes it too.
  await margin(page).getByRole('button', { name: /^Hide/ }).click();
  await open(review(page), false);

  // From the command list's shortcut.
  await page.keyboard.press('ControlOrMeta+k');
  await page.keyboard.press('m');
  await expect(margin(page)).toBeVisible();
  await open(review(page), true);
});

test('without room or anything to show beside the text, the Comments view opens', async ({
  page,
}) => {
  await start(page);
  await review(page).click();
  await expect(view(page, 'Comments')).toBeVisible();
  await open(review(page), true);
  await review(page).click();
  await expect(view(page, 'Comments')).toBeHidden();
  await open(review(page), false);

  await change(page);
  await page.setViewportSize({ width: 900, height: 900 });
  await expect(margin(page)).toBeHidden();
  await open(review(page), false);
  await review(page).click();
  await expect(view(page, 'Comments').locator('change-card')).toBeVisible();
});
