import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import { editorReady, setSource } from '../support/editor.ts';
import { openView } from '../support/views.ts';

/** Where each paper is: the Career view's submissions (ADR 0062). */

const career = (page: Page) => page.getByRole('tabpanel', { name: 'Career' });
const day = (ago: number) => {
  const d = new Date(Date.now() - ago * 86_400_000);
  const two = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
};

test('a paper goes to a journal, is revised, rejected, and sent on', async ({
  page,
}) => {
  await page.goto('/');
  await setSource(
    page,
    String.raw`\documentclass{article}\begin{document}\cite{lee}\bibliography{refs}\end{document}`
  );
  await openView(page, 'References');
  await page.locator('.import-bib-input').setInputFiles({
    name: 'refs.bib',
    mimeType: 'text/plain',
    buffer: Buffer.from('@article{lee, title={T}, journal={Green Letters}}'),
  });
  await openView(page, 'Versions');
  await page.getByRole('button', { name: 'Save version' }).click();
  await openView(page, 'Career');
  await career(page).getByRole('button', { name: 'A Short Example' }).click();
  const dialog = page.getByRole('dialog', { name: 'A Short Example' });
  await expect(dialog).toContainText('Not sent anywhere yet.');
  await dialog.getByRole('button', { name: 'Green Letters (1)' }).click();
  await expect(dialog.getByLabel(/^Your list/)).toHaveValue('Green Letters');

  const add = dialog.getByRole('button', { name: 'Add to the record' });
  await add.click();
  await expect(dialog.getByRole('alert')).toHaveText(
    'Enter where you sent it.'
  );
  await dialog.getByLabel('Journal or conference').fill('First Journal');
  await dialog.getByLabel('On', { exact: true }).fill(day(40));
  await add.click();
  await expect(dialog.getByRole('status')).toHaveText(
    'Added. v0.0.1 is now marked “submitted”.'
  );
  await expect(dialog).toContainText('Submitted to First Journal, v0.0.1');

  await dialog.getByLabel('It was').selectOption('Revise');
  await dialog.getByLabel('On', { exact: true }).fill(day(3));
  await add.click();
  await dialog.getByLabel('What', { exact: true }).fill('Revision due');
  await dialog.getByLabel('When').fill(day(-5));
  await dialog.getByLabel('When').blur();
  await dialog.getByRole('button', { name: 'Close' }).click();
  const waiting = career(page).getByRole('group').filter({
    hasText: 'Waiting for you (1)',
  });
  await expect(waiting).toContainText('Revise: First Journal');
  await expect(waiting).toContainText('Revision due in 5 days');
  await expect(waiting).toContainText('(3 days)');

  // The reviewers' points are the revision pack's, kept round by round.
  await career(page).getByRole('button', { name: 'A Short Example' }).click();
  await dialog
    .getByRole('button', { name: 'Open the response to reviewers' })
    .click();
  const revision = page.getByRole('dialog', { name: 'Revision' });
  const report = revision.getByLabel('Reviewers’ report');
  await report.fill('Reviewer 1\n1. Why light?\n2. How many plants?');
  await revision.getByRole('button', { name: 'Add points' }).click();
  await revision.getByLabel('Who answers “Why light?”').fill('Ann');
  await revision.getByLabel('Reply to “Why light?”').fill('Because.');
  await revision.getByRole('button', { name: 'Start the next round' }).click();
  await expect(revision.getByLabel('Review round')).toHaveValue('2');
  await expect(revision.getByLabel(/^Reply to/)).toHaveCount(0);
  await revision.getByLabel('Review round').selectOption('1');
  await expect(revision.getByLabel('Who answers “Why light?”')).toHaveValue(
    'Ann'
  );
  await revision.getByRole('button', { name: 'Close' }).click();

  await career(page).getByRole('button', { name: 'A Short Example' }).click();
  await expect(dialog).toContainText('1 of 2 still to answer.');
  await dialog.getByLabel('It was').selectOption('Rejected');
  await add.click();
  await expect(dialog.getByRole('status')).toHaveText(
    'Next on your list: Green Letters.'
  );
  await expect(dialog.getByLabel('Journal or conference')).toHaveValue(
    'Green Letters'
  );
  await add.click();
  await dialog.getByRole('button', { name: 'Close' }).click();

  // Kept.
  await page.reload();
  await editorReady(page);
  await expect(career(page)).toContainText('Submitted: Green Letters');
});

test('a paper written elsewhere is followed too', async ({ page }) => {
  await page.goto('/');
  await editorReady(page);
  await openView(page, 'Career');
  await career(page)
    .getByRole('button', { name: 'Add a paper from elsewhere' })
    .click();
  const dialog = page.getByRole('dialog', { name: 'A paper from elsewhere' });
  await dialog.getByLabel('Title', { exact: true }).fill('Written in Word');
  await page.keyboard.press('Tab');
  const titled = page.getByRole('dialog', { name: 'Written in Word' });
  await titled.getByLabel('Journal or conference').fill('Old Journal');
  await titled.getByRole('button', { name: 'Add to the record' }).click();
  await expect(titled).toContainText('Submitted to Old Journal');
  await titled.getByRole('button', { name: 'Close' }).click();
  const paper = career(page).getByRole('button', { name: 'Written in Word' });
  await expect(career(page)).toContainText('With a journal (1)');
  await paper.click();
  await titled.getByRole('button', { name: 'Remove this paper' }).click();
  await expect(paper).toHaveCount(0);
});
