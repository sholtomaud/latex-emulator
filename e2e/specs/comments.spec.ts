import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import { editorReady, setSource, selectWord } from '../support/editor.ts';
import { openView } from '../support/views.ts';

/**
 * Comments (ADR 0025): threads on a selection, their own underline in the
 * editor, kept in step with edits, replies and resolving, kept per
 * document across reloads, never in the .tex. These cover the Comments
 * view, which takes over when the margin (ADR 0035,
 * track-changes.spec.ts) is hidden.
 */

const SOURCE =
  '\\documentclass{article}\n\\begin{document}\nEnergy is the currency of systems.\n\\end{document}\n';

const view = (page: Page) => page.getByRole('region', { name: 'Comments' });
const threads = (page: Page) =>
  view(page)
    .getByRole('list', { name: 'Comment threads' })
    .getByRole('listitem')
    .filter({ has: page.locator('.thread-quote') });
const underline = (page: Page) => page.locator('latex-editor .latex-comment');
const editorValue = (page: Page) =>
  page.evaluate(
    () =>
      (document.querySelector('latex-editor') as unknown as { value: string })
        .value
  );

async function comment(page: Page, word: string, text: string) {
  await selectWord(page, word);
  await page.keyboard.press('ControlOrMeta+Alt+m');
  await expect(
    view(page).getByRole('form', { name: 'New comment' })
  ).toBeVisible();
  await view(page).getByLabel('Comment', { exact: true }).fill(text);
  await view(page)
    .getByLabel('Comment', { exact: true })
    .press('ControlOrMeta+Enter');
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() =>
    localStorage.setItem('latex-emulator:review-margin', 'false')
  );
  await page.goto('/');
  await editorReady(page);
  await setSource(page, SOURCE);
});

test('Ctrl/⌘+Alt+M comments on the selection: a thread, and its own underline', async ({
  page,
}) => {
  await expect(view(page)).toBeHidden();
  await comment(page, 'Energy', 'Define energy here?');
  await expect(view(page)).toBeVisible();
  await expect(threads(page)).toHaveCount(1);
  await expect(threads(page).first()).toContainText('“Energy”');
  await expect(threads(page).first()).toContainText(
    /You\s*Define energy here\?/
  );
  await expect(underline(page)).toHaveText('Energy');
  // The comment is not in the document.
  expect(await editorValue(page)).toBe(SOURCE);
});

test('the underline follows edits before and inside the commented text', async ({
  page,
}) => {
  await comment(page, 'currency', 'Metaphor?');
  await expect(underline(page)).toHaveText('currency');
  // Type at the start of line 3: the range moves with its text.
  await page
    .locator('latex-editor .view-line', { hasText: 'Energy' })
    .click({ position: { x: 1, y: 5 } });
  await page.keyboard.press('Home');
  await page.keyboard.type('Note: ');
  await expect(underline(page)).toHaveText('currency');
  await expect(threads(page).first()).toContainText('“currency”');
});

test('reply, resolve (the underline goes) and reopen; kept across a reload', async ({
  page,
}) => {
  await comment(page, 'systems', 'Which systems?');
  const thread = threads(page).first();
  await thread.getByLabel('Reply').fill('Ecological ones.');
  await thread.getByRole('button', { name: 'Reply' }).click();
  await expect(thread).toContainText(/You\s*Ecological ones\./);
  await expect(thread.getByLabel('Reply')).toHaveValue('');

  await thread.getByRole('button', { name: 'Resolve' }).click();
  await expect(underline(page)).toHaveCount(0);
  await expect(thread).toHaveAccessibleName(/resolved/);

  await page.waitForTimeout(700);
  await page.reload();
  await editorReady(page);
  await openView(page, 'Comments');
  await expect(threads(page)).toHaveCount(1);
  await expect(threads(page).first()).toContainText('Ecological ones.');
  await threads(page).first().getByRole('button', { name: 'Reopen' }).click();
  await expect(underline(page)).toHaveText('systems');
});

test('each document has its own comments; deleted text is reported, not dropped', async ({
  page,
}) => {
  await comment(page, 'Energy', 'One');
  await openView(page, 'Explorer');
  await page.getByRole('button', { name: 'New document' }).click();
  await openView(page, 'Comments');
  await expect(threads(page)).toHaveCount(0);
  await openView(page, 'Explorer');
  await page
    .getByRole('button', { name: 'A Short Example', exact: true })
    .click();
  await openView(page, 'Comments');
  await expect(threads(page)).toHaveCount(1);

  await setSource(
    page,
    SOURCE.replace('Energy is the currency', 'Power is the currency')
  );
  await expect(threads(page).first()).toContainText(
    'Its text is no longer in the document.'
  );
  await expect(underline(page)).toHaveCount(0);
});
